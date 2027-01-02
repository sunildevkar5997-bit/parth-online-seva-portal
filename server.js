"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const { AsyncLocalStorage } = require("node:async_hooks");

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = String(process.env.NODE_ENV || "").toLowerCase() === "production";
const SHOP_NAME = process.env.SHOP_NAME || "PARTH ONLINE SEVA";
const SHOP_UPI = process.env.SHOP_UPI || "";
const SHOP_PHONE = process.env.SHOP_PHONE || "";
const SHOP_ADDR = process.env.SHOP_ADDRESS || "महा-ई-सेवा केंद्र व CSC सेंटर";
const SHOP_MAP_URL = process.env.SHOP_MAP_URL || "";
const SHOP_BANNER = process.env.SHOP_BANNER || "📢 ताज्या सेवा: नवीन/दुरुस्ती PAN • Voter मो. बदल • ७/१२ गाव यादी • आधार पत्ता बदल • दाखले";
const SHOP_PIN = process.env.SHOP_PIN || (IS_PRODUCTION ? "" : "4321");
const SHOP_PIN_HASH = String(process.env.SHOP_PIN_HASH || "").trim();
const SHOP_SECRET_REF = SHOP_PIN_HASH || SHOP_PIN;

const SERVICE_ACCESS_MATRIX = Object.freeze({
  customer: Object.freeze({
    allowed: ["read_public_config", "submit_own_order", "track_own_order_with_pin"],
    forbidden: ["read_other_orders", "edit_prices", "admin_actions"]
  }),
  agent: Object.freeze({
    allowed: ["create_own_agent_orders", "read_own_agent_orders", "resubmit_own_reverted_order"],
    forbidden: ["read_other_agent_orders", "edit_rates", "admin_config", "delete_orders"]
  }),
  admin: Object.freeze({
    allowed: ["manage_orders", "manage_rates_and_config", "view_audit_and_metrics"],
    forbidden: ["unauthenticated_db_overwrite", "bypass_version_check"]
  }),
  razorpay_checkout: Object.freeze({
    keyEnv: "RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET",
    allowed: ["create_order", "fetch_order_status_reconcile"],
    forbidden: ["verify_webhooks_in_prod", "refunds_without_admin_trigger", "portal_auth_signing"]
  }),
  razorpay_webhook: Object.freeze({
    keyEnv: "RAZORPAY_WEBHOOK_SECRET",
    allowed: ["verify_incoming_razorpay_webhook_hmac"],
    forbidden: ["create_orders", "modify_rates", "admin_login"]
  }),
  upstash_redis: Object.freeze({
    keyEnv: "UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN",
    allowed: ["get_setex_del_portal_keys"],
    forbidden: ["arbitrary_eval_lua", "admin_auth"]
  }),
  firebase_rtdb: Object.freeze({
    keyEnv: "FIREBASE_DB_URL + FIREBASE_DB_SECRET",
    allowed: ["read_write_portal_state_path_only"],
    forbidden: ["cross_project_admin", "payment_signing"]
  }),
  backup_offsite: Object.freeze({
    keyEnv: "BACKUP_WEBHOOK_URL + BACKUP_WEBHOOK_TOKEN",
    allowed: ["append_only_snapshot_upload"],
    forbidden: ["read_live_db", "trigger_deploys"]
  }),
  render_deploy_ci: Object.freeze({
    keyEnv: "RENDER_API_KEY + RENDER_SERVICE_ID",
    allowed: ["list_deploys", "trigger_rollback_on_failed_health"],
    forbidden: ["read_customer_vault", "modify_env_secrets"]
  })
});

function getMinimumAccessReport() {
  const warnings = [];
  if (!SHOP_PIN_HASH && (!SHOP_PIN || SHOP_PIN === "4321")) {
    warnings.push("default_or_missing_shop_pin");
  }
  const hasRzp = !!(process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_SECRET);
  if (hasRzp && !String(process.env.RAZORPAY_WEBHOOK_SECRET || "").trim()) {
    warnings.push("razorpay_webhook_secret_not_separated");
  }
  if (hasRzp && String(process.env.RAZORPAY_WEBHOOK_SECRET || "") && process.env.RAZORPAY_WEBHOOK_SECRET === process.env.RAZORPAY_KEY_SECRET) {
    warnings.push("razorpay_webhook_shares_api_secret");
  }
  if (!String(process.env.AUTH_SECRET || process.env.SESSION_SECRET || "").trim() && IS_PRODUCTION) {
    warnings.push("ephemeral_auth_secret_in_production");
  }
  return {
    ok: warnings.length === 0,
    productionMode: IS_PRODUCTION,
    defaultPinBlocked: IS_PRODUCTION && !SHOP_PIN_HASH && (!SHOP_PIN || SHOP_PIN === "4321"),
    warnings,
    matrix: SERVICE_ACCESS_MATRIX
  };
}
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "portal_db.json");
const RZP_ID = process.env.RAZORPAY_KEY_ID || "";
const RZP_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const WA_TOKEN = process.env.WA_TOKEN || "";
const WA_PHONE_ID = process.env.WA_PHONE_NUMBER_ID || "";
const CALLMEBOT_APIKEY = process.env.CALLMEBOT_APIKEY || "";
const OWNER_WA_PHONE = process.env.OWNER_WA_PHONE || "";

const CARDS = [
  {
    "id": "farmercard",
    "cat": "card",
    "ic": "🌾",
    "lbl": "Farmer ID",
    "defMode": "no_pdf",
    "feeNote": "Agristack शेतकरी नोंदणी, दुरुस्ती व कार्ड",
    "docs": [
      "आधार कार्ड व आधार लिंक मोबाईल (OTP)",
      "जमीन ७/१२ गट नंबर (पाहण्यासाठी प्रत)"
    ],
    "docSlots": [
      {
        "k": "आधार",
        "l": "🪪 आधार कार्ड *"
      },
      {
        "k": "७-१२",
        "l": "📜 जमीन ७/१२ / ८-अ *"
      }
    ],
    "subOpts": [
      {
        "sid": "new",
        "lbl": "🆕 नवीन Farmer ID",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "Agristack नवीन शेतकरी नोंदणी व कार्ड (e-KYC द्वारे)",
        "docs": [
          "आधार कार्ड व लिंक मोबाईल OTP",
          "जमीन ७/१२ सर्व्हे/गट क्र."
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
          },
          {
            "k": "७-१२",
            "l": "📜 जमीन ७/१२ / ८-अ *"
          }
        ]
      },
      {
        "sid": "corr",
        "lbl": "✏️ गट नंबर जोडणे / दुरुस्ती",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "Farmer ID मध्ये नवीन ७/१२ गट जोडणे / नाव दुरुस्ती",
        "docIdLbl": "जुना Farmer ID क्र. (असल्यास)",
        "docIdPh": "उदा. MH-FARM-xxxx",
        "docs": [
          "आधार कार्ड + OTP",
          "जुना Farmer ID व नवीन ७/१२ उतारा"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
          },
          {
            "k": "नवीन७१२",
            "l": "📜 नवीन जमीन ७/१२ उतारा *"
          }
        ]
      },
      {
        "sid": "pmkisan",
        "lbl": "💰 PM-KISAN / नमो शेतकरी e-KYC",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "PM-KISAN व नमो शेतकरी हप्ता स्टेटस / e-KYC / बँक सीडिंग तपासणी",
        "docIdLbl": "PM-KISAN Reg No. (असल्यास)",
        "docIdPh": "उदा. MHxxxxxxxxx",
        "docs": [
          "१२ अंकी आधार नंबर",
          "आधार लिंक मोबाईल (OTP)"
        ],
        "docSlots": []
      },
      {
        "sid": "dl",
        "lbl": "💳 Farmer ID Download / PVC प्रिंट",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "आधार OTP वरून Farmer ID कार्ड डाउनलोड व PVC स्मार्ट कार्ड प्रिंट",
        "docIdLbl": "Farmer ID क्र. (असल्यास)",
        "docIdPh": "उदा. MH-FARM-xxxx",
        "docs": [
          "१२ अंकी आधार नंबर",
          "आधार लिंक मोबाईल (OTP)"
        ],
        "docSlots": []
      }
    ],
    "rate": 50
  },
  {
    "id": "pmkisan",
    "cat": "online",
    "ic": "💰",
    "lbl": "PM-KISAN सन्मान निधी",
    "defMode": "no_pdf",
    "eta": "⏱️ १-२ दिवस",
    "feeNote": "PM-KISAN (प्रधानमंत्री किसान सन्मान निधी): नवीन नोंदणी, e-KYC, हप्ता स्टेटस, बँक-आधार (NPCI) व लँड सीडिंग (७/१२ नोंद)",
    "customerBanner": "पात्र शेतकऱ्यांना वर्षाला ₹६,००० (₹२,००० × ३ हप्ते). सरकारी नियम व प्रक्रिया वेळोवेळी बदलू शकतात.",
    "docs": [
      "आधार कार्ड",
      "जमिनीची कागदपत्रे (७/१२ उतारा आणि ८-अ)",
      "आधारसोबत लिंक असलेले बँक पासबुक",
      "चालू मोबाईल नंबर (OTP साठी)"
    ],
    "docSlots": [
      { "k": "आधार", "l": "🪪 आधार कार्ड *" },
      { "k": "७-१२_८-अ", "l": "📜 जमीन ७/१२ व ८-अ उतारा *" },
      { "k": "बँक_पासबुक", "l": "🏦 बँक पासबुक (आधार लिंक) *" }
    ],
    "subOpts": [
      {
        "sid": "new",
        "lbl": "🆕 नवीन नोंदणी (New Registration)",
        "rate": 0,
        "mode": "no_pdf",
        "eta": "⏱️ १-२ दिवस",
        "feeNote": "PM-KISAN नवीन शेतकरी नोंदणी (७/१२ व ८-अ आधारे)",
        "docs": [
          "आधार कार्ड",
          "जमिनीची कागदपत्रे (७/१२ उतारा आणि ८-अ)",
          "आधारसोबत लिंक असलेले बँक पासबुक",
          "चालू मोबाईल नंबर (OTP साठी)"
        ],
        "docSlots": [
          { "k": "आधार", "l": "🪪 आधार कार्ड *" },
          { "k": "७-१२_८-अ", "l": "📜 जमीन ७/१२ व ८-अ उतारा *" },
          { "k": "बँक_पासबुक", "l": "🏦 बँक पासबुक (आधार लिंक) *" }
        ]
      },
      {
        "sid": "ekyc",
        "lbl": "📱 e-KYC पूर्ण करणे",
        "rate": 0,
        "mode": "no_pdf",
        "eta": "⚡ १५-३० मि.",
        "feeNote": "हप्ते नियमित मिळण्यासाठी PM-KISAN e-KYC पूर्ण करणे (OTP / CSC फिंगरप्रिंट)",
        "docIdLbl": "PM-KISAN Reg No. (असल्यास)",
        "docIdPh": "उदा. MHxxxxxxxxx",
        "docs": [
          "आधार कार्ड (१२ अंकी आधार नंबर)",
          "आधार लिंक मोबाईल (OTP साठी) किंवा CSC बायोमेट्रिक"
        ],
        "docSlots": []
      },
      {
        "sid": "status",
        "lbl": "🔍 स्टेटस तपासणे (Know Your Status)",
        "rate": 0,
        "mode": "no_pdf",
        "eta": "⚡ १५-३० मि.",
        "feeNote": "हप्ता आला आहे की नाही किंवा कोणत्या कारणामुळे थांबला आहे हे तपासणे",
        "docIdLbl": "PM-KISAN Registration No. (असल्यास)",
        "docIdPh": "उदा. MHxxxxxxxxx",
        "docs": [
          "PM-KISAN रजिस्ट्रेशन नंबर किंवा आधार नंबर",
          "रजिस्टर्ड मोबाईल नंबर (OTP साठी)"
        ],
        "docSlots": []
      },
      {
        "sid": "bank_npci",
        "lbl": "🏦 बँक व आधार लिंकिंग (NPCI / DBT)",
        "rate": 0,
        "mode": "no_pdf",
        "eta": "⚡ १५-३० मि.",
        "feeNote": "बँक खाते आधारसोबत लिंक (NPCI / DBT enabled) आहे का ते तपासणे",
        "docIdLbl": "PM-KISAN Reg No. (असल्यास)",
        "docIdPh": "उदा. MHxxxxxxxxx",
        "docs": [
          "आधार कार्ड",
          "आधारसोबत लिंक असलेले बँक पासबुक",
          "चालू मोबाईल नंबर (OTP साठी)"
        ],
        "docSlots": [
          { "k": "आधार", "l": "🪪 आधार कार्ड (ऐच्छिक)" },
          { "k": "बँक_पासबुक", "l": "🏦 बँक पासबुक (ऐच्छिक)" }
        ]
      },
      {
        "sid": "land_seeding",
        "lbl": "📜 लँड सीडिंग (७/१२ नोंद अपडेट)",
        "rate": 0,
        "mode": "no_pdf",
        "eta": "⏱️ १-२ दिवस",
        "feeNote": "Land Seeding: No असल्यास ७/१२ व ८-अ जमीन माहिती पोर्टलवर अपडेट करण्यासाठी अर्ज / मार्गदर्शन",
        "docIdLbl": "PM-KISAN Registration No. (असल्यास)",
        "docIdPh": "उदा. MHxxxxxxxxx",
        "docs": [
          "आधार कार्ड",
          "जमिनीची कागदपत्रे (७/१२ उतारा आणि ८-अ)",
          "PM-KISAN रजिस्ट्रेशन नंबर (असल्यास)",
          "चालू मोबाईल नंबर"
        ],
        "docSlots": [
          { "k": "आधार", "l": "🪪 आधार कार्ड *" },
          { "k": "७-१२_८-अ", "l": "📜 जमीन ७/१२ व ८-अ उतारा *" }
        ]
      }
    ],
    "rate": 0
  },
  {
    "id": "mahasarathi",
    "cat": "card",
    "ic": "🏛️",
    "lbl": "Maha ID / महासारथी",
    "defMode": "no_pdf",
    "feeNote": "महासार्थी / MahaID नोंदणी, पिन रीसेट व स्मार्ट कार्ड",
    "docs": [
      "१२ अंकी आधार नंबर",
      "आधार लिंक मोबाईल (OTP)",
      "जन्मतारीख व पत्ता माहिती (कागदपत्र अपलोड नाही)"
    ],
    "docSlots": [],
    "subOpts": [
      {
        "sid": "new",
        "lbl": "🆕 नवीन Maha ID",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "महासार्थी नवीन नोंदणी व स्मार्ट कार्ड (फक्त आधार नं. + OTP)",
        "docs": [
          "१२ अंकी आधार नंबर",
          "आधार लिंक मोबाईल (OTP)",
          "जन्मतारीख व पत्ता माहिती (कोणतेही डॉक्युमेंट अपलोड नाही)"
        ],
        "docSlots": []
      },
      {
        "sid": "find",
        "lbl": "🔍 आधारवरून Maha ID नं. शोध / पिन रीसेट",
        "rate": 40,
        "mode": "no_pdf",
        "feeNote": "आधारवरून Maha ID नंबर शोधणे व पासवर्ड/पिन रीसेट",
        "docs": [
          "१२ अंकी आधार नंबर",
          "आधार लिंक मोबाईल (OTP)",
          "जन्मतारीख"
        ],
        "docSlots": []
      },
      {
        "sid": "corr",
        "lbl": "✏️ Maha ID प्रोफाइल / मोबाईल दुरुस्ती",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "Maha ID मधील मोबाईल नंबर, पत्ता किंवा प्रोफाइल माहिती अपडेट",
        "docs": [
          "१२ अंकी आधार नंबर",
          "नवीन / लिंक मोबाईल (OTP)"
        ],
        "docSlots": []
      },
      {
        "sid": "pvc",
        "lbl": "🪪 Maha ID PVC प्रिंट",
        "rate": 50,
        "mode": "pdf",
        "feeNote": "तयार Maha ID PDF चे PVC स्मार्ट कार्ड प्रिंट",
        "docs": [
          "Maha ID PDF / फोटो"
        ],
        "docSlots": [
          {
            "k": "MahaID",
            "l": "📄 Maha ID PDF / फोटो *"
          }
        ]
      }
    ],
    "rate": 50
  },
  {
    "id": "newpan",
    "cat": "online",
    "ic": "💳",
    "lbl": "PAN Card सेवा",
    "defMode": "no_pdf",
    "feeNote": "नवीन PAN, दुरुस्ती, हरवलेले Reprint, PAN शोध व आधार लिंक",
    "docs": [
      "आधार कार्ड (पुढची + मागची बाजू - POI/POA)",
      "२ पासपोर्ट साईज फोटो",
      "पांढऱ्या कागदावर सही (Signature)",
      "जन्म / वय पुरावा निवडा"
    ],
    "docSlots": [
      {
        "k": "आधार",
        "l": "🪪 आधार कार्ड (पुढची+मागची) *"
      },
      {
        "k": "फोटो",
        "l": "📷 पासपोर्ट साईज फोटो *"
      },
      {
        "k": "सही",
        "l": "✍️ पांढऱ्या कागदावर सही (Sign) *"
      },
      {
        "k": "जन्मपुरावा",
        "l": "🎂 जन्म / वय पुरावा (Proof निवडा) *",
        "proofOpts": [
          "Birth Certificate (जन्म दाखला)",
          "Pension Payment Order",
          "Marriage Certificate (लग्न प्रमाणपत्र)",
          "Matriculation Certificate (दहावी सर्टिफिकेट)",
          "Passport (पासपोर्ट)",
          "Driving License (ड्रायव्हिंग लायसन्स)",
          "Domicile Certificate (रहिवासी/डोमिसाईल)",
          "Affidavit (प्रतिज्ञापत्र)",
          "Matriculation Marksheet (दहावी मार्कशीट)",
          "Elector's Photo ID Card (मतदार कार्ड)",
          "AABHA CARD",
          "CGHS Card",
          "ECHS Photo Card",
          "Aadhaar Card / शाळा दाखला (LC)"
        ]
      }
    ],
    "subOpts": [
      {
        "sid": "new",
        "lbl": "🆕 नवीन PAN Apply",
        "rate": 150,
        "mode": "no_pdf",
        "feeNote": "ऑनलाइन Form 49A व डॉक्युमेंट अपलोड सेवा",
        "docs": [
          "आधार कार्ड (पुढची + मागची बाजू - POI/POA)",
          "२ पासपोर्ट साईज फोटो",
          "पांढऱ्या कागदावर सही (Signature)",
          "जन्म / वय पुरावा निवडा (१४ पर्याय उपलब्ध)"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड (पुढची+मागची) *"
          },
          {
            "k": "फोटो",
            "l": "📷 पासपोर्ट साईज फोटो *"
          },
          {
            "k": "सही",
            "l": "✍️ पांढऱ्या कागदावर सही (Sign) *"
          },
          {
            "k": "जन्मपुरावा",
            "l": "🎂 जन्म / वय पुरावा (Proof निवडा) *",
            "proofOpts": [
              "Birth Certificate (जन्म दाखला)",
              "Pension Payment Order",
              "Marriage Certificate (लग्न प्रमाणपत्र)",
              "Matriculation Certificate (दहावी सर्टिफिकेट)",
              "Passport (पासपोर्ट)",
              "Driving License (ड्रायव्हिंग लायसन्स)",
              "Domicile Certificate (रहिवासी/डोमिसाईल)",
              "Affidavit (प्रतिज्ञापत्र)",
              "Matriculation Marksheet (दहावी मार्कशीट)",
              "Elector's Photo ID Card (मतदार कार्ड)",
              "AABHA CARD",
              "CGHS Card",
              "ECHS Photo Card",
              "Aadhaar Card / शाळा दाखला (LC)"
            ]
          }
        ]
      },
      {
        "sid": "corr",
        "lbl": "✏️ PAN दुरुस्ती (Correction)",
        "rate": 150,
        "mode": "no_pdf",
        "feeNote": "नाव / जन्मतारीख / वडील नाव / फोटो-सही दुरुस्ती सेवा",
        "docIdLbl": "जुना १० अंकी PAN नंबर *",
        "docIdPh": "उदा. ABCDE1234F",
        "docIdReq": true,
        "docs": [
          "जुना PAN नंबर / कॉपी",
          "आधार कार्ड (पुढची + मागची बाजू)",
          "२ पासपोर्ट फोटो व पांढऱ्या कागदावर सही",
          "दुरुस्तीचा पुरावा निवडा (१०वी / जन्म दाखला / विवाह / राजपत्र)"
        ],
        "docSlots": [
          {
            "k": "जुनाPAN",
            "l": "💳 जुने PAN कार्ड कॉपी (असल्यास)"
          },
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड (पुढची+मागची) *"
          },
          {
            "k": "फोटो",
            "l": "📷 पासपोर्ट साईज फोटो *"
          },
          {
            "k": "सही",
            "l": "✍️ सही (Signature) *"
          },
          {
            "k": "दुरुस्तीपुरावा",
            "l": "📑 दुरुस्ती पुरावा निवडा *",
            "proofOpts": [
              "Aadhaar Card (आधार कार्ड)",
              "Birth Certificate (जन्म दाखला)",
              "Matriculation Certificate / Marksheet (दहावी)",
              "Marriage Certificate (लग्न प्रमाणपत्र)",
              "Gazette Notification (राजपत्र)",
              "Passport / Driving License / Voter ID"
            ]
          }
        ]
      },
      {
        "sid": "lost",
        "lbl": "🔄 हरवलेले PAN Reprint",
        "rate": 120,
        "mode": "no_pdf",
        "feeNote": "हरवलेले/खराब झालेले PAN कार्ड Reprint ऑर्डर सेवा (आधार OTP द्वारे)",
        "docIdLbl": "PAN नंबर (माहित असल्यास) / पावती क्र.",
        "docIdPh": "उदा. ABCDE1234F (माहित नसल्यास आधार द्या)",
        "docs": [
          "PAN नंबर (किंवा आधारवरून शोध)",
          "१२ अंकी आधार नंबर व लिंक मोबाईल (OTP)",
          "जन्मतारीख (आधार किंवा PAN प्रत असल्यास ऐच्छिक)"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार / जुनी PAN प्रत (PAN नं. माहीत नसल्यास ऐच्छिक)"
          }
        ]
      },
      {
        "sid": "find",
        "lbl": "🔍 आधारवरून हरवलेला PAN शोध / तपशील",
        "rate": 60,
        "mode": "no_pdf",
        "feeNote": "आधार क्र. वरून हरवलेला PAN नंबर शोधणे किंवा PAN क्र. वरून नाव/लिंक Details तपासणे",
        "docIdLbl": "PAN नंबर (फक्त Details हवे असल्यास)",
        "docIdPh": "हरवलेला असेल तर रिकामा सोडा",
        "docs": [
          "१२ अंकी आधार नंबर व लिंक मोबाईल (OTP)",
          "पूर्ण नाव व जन्मतारीख (किंवा PAN नंबर)"
        ],
        "docSlots": []
      },
      {
        "sid": "link",
        "lbl": "🔗 PAN - आधार लिंक",
        "rate": 1100,
        "mode": "no_pdf",
        "feeNote": "PAN - आधार लिंक पडताळणी व ऑनलाईन अर्ज सेवा (कागदपत्र अपलोड नाही)",
        "docIdLbl": "१० अंकी PAN नंबर *",
        "docIdPh": "उदा. ABCDE1234F",
        "docIdReq": true,
        "docs": [
          "१० अंकी PAN नंबर",
          "१२ अंकी आधार नंबर (नाव व DOB जुळणारे)",
          "OTP साठी मोबाईल नंबर (कोणतेही डॉक्युमेंट अपलोड नाही)"
        ],
        "docSlots": []
      },
      {
        "sid": "epan",
        "lbl": "⬇️ e-PAN Download / PVC",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "PAN नंबर + आधार OTP वरून तात्काळ e-PAN PDF डाउनलोड व PVC प्रिंट",
        "docIdLbl": "१० अंकी PAN / पावती क्र. *",
        "docIdPh": "उदा. ABCDE1234F किंवा 15-digit Ack",
        "docIdReq": true,
        "docs": [
          "१० अंकी PAN नंबर किंवा पावती क्र.",
          "जन्मतारीख व आधार लिंक मोबाईल (OTP)"
        ],
        "docSlots": []
      }
    ],
    "rate": 150
  },
  {
    "id": "newvoter",
    "cat": "online",
    "ic": "🗳️",
    "lbl": "Voter ID सेवा",
    "defMode": "no_pdf",
    "feeNote": "नवीन नोंदणी (Form-6), मोबाईल लिंक (Form-8), नाव/पत्ता दुरुस्ती व EPIC शोध",
    "docs": [
      "आधार कार्ड",
      "पासपोर्ट साईज फोटो",
      "वयाचा पुरावा",
      "रहिवासी पुरावा"
    ],
    "docSlots": [
      {
        "k": "आधार",
        "l": "🪪 आधार कार्ड *"
      },
      {
        "k": "फोटो",
        "l": "📷 पासपोर्ट साईज फोटो *"
      },
      {
        "k": "वयपुरावा",
        "l": "🎂 वयाचा पुरावा निवडा *",
        "proofOpts": [
          "Birth Certificate (जन्म दाखला)",
          "Matriculation Certificate / Marksheet (दहावी)",
          "Aadhaar Card (आधार कार्ड)",
          "Indian Passport (पासपोर्ट)",
          "Driving License (ड्रायव्हिंग लायसन्स)",
          "शाळा सोडल्याचा दाखला (LC)"
        ]
      },
      {
        "k": "पत्तापुरावा",
        "l": "🏠 रहिवासी पुरावा निवडा *",
        "proofOpts": [
          "Aadhaar Card (आधार कार्ड)",
          "Electricity / Water / Gas Bill (वीजबिल)",
          "Ration Card (रेशन कार्ड)",
          "Bank / Post Office Passbook",
          "Indian Passport",
          "Registered Rent Agreement"
        ]
      }
    ],
    "subOpts": [
      {
        "sid": "new",
        "lbl": "🆕 नवीन Voter ID (Form-6)",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "१८+ नवीन मतदार नोंदणी (Form-6) पोर्टल अर्ज व कार्ड",
        "docs": [
          "आधार कार्ड",
          "पासपोर्ट साईज फोटो",
          "वयाचा पुरावा (जन्म दाखला / दहावी / आधार)",
          "रहिवासी पुरावा (आधार / वीजबिल / रेशन कार्ड)"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
          },
          {
            "k": "फोटो",
            "l": "📷 पासपोर्ट साईज फोटो *"
          },
          {
            "k": "वयपुरावा",
            "l": "🎂 वयाचा पुरावा निवडा *",
            "proofOpts": [
              "Birth Certificate (जन्म दाखला)",
              "Matriculation Certificate / Marksheet (दहावी)",
              "Aadhaar Card (आधार कार्ड)",
              "Indian Passport (पासपोर्ट)",
              "Driving License (ड्रायव्हिंग लायसन्स)",
              "शाळा सोडल्याचा दाखला (LC)"
            ]
          },
          {
            "k": "पत्तापुरावा",
            "l": "🏠 रहिवासी पुरावा निवडा *",
            "proofOpts": [
              "Aadhaar Card (आधार कार्ड)",
              "Electricity / Water / Gas Bill (वीजबिल)",
              "Ration Card (रेशन कार्ड)",
              "Bank / Post Office Passbook",
              "Indian Passport",
              "Registered Rent Agreement"
            ]
          }
        ]
      },
      {
        "sid": "mob",
        "lbl": "📱 मोबाईल नंबर बदल / लिंक",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "मतदार ओळखपत्राला (EPIC) नवीन मोबाईल नंबर लिंक करणे (Form-8)",
        "docIdLbl": "मतदार ओळखपत्र क्र. (EPIC No) *",
        "docIdPh": "उदा. XXXXXXXXXX",
        "docIdReq": true,
        "docs": [
          "EPIC (मतदार कार्ड) नंबर",
          "१२ अंकी आधार नंबर व नवीन मोबाईल (OTP)"
        ],
        "docSlots": []
      },
      {
        "sid": "corr",
        "lbl": "✏️ नाव / पत्ता / फोटो दुरुस्ती",
        "rate": 80,
        "mode": "no_pdf",
        "feeNote": "मतदार कार्ड नाव, पत्ता (स्थानांतर), जन्मतारीख किंवा फोटो दुरुस्ती (Form-8)",
        "docIdLbl": "मतदार ओळखपत्र क्र. (EPIC No) *",
        "docIdPh": "उदा. XXXXXXXXXX",
        "docIdReq": true,
        "docs": [
          "EPIC नंबर व जुने मतदार कार्ड",
          "आधार कार्ड व पासपोर्ट फोटो",
          "दुरुस्तीचा पुरावा निवडा"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
          },
          {
            "k": "फोटो",
            "l": "📷 नवीन पासपोर्ट फोटो (फोटो बदलायचा असल्यास)"
          },
          {
            "k": "दुरुस्तीपुरावा",
            "l": "📑 दुरुस्ती / पत्ता पुरावा निवडा *",
            "proofOpts": [
              "Aadhaar Card (आधार कार्ड)",
              "Electricity / Water / Gas Bill (वीजबिल)",
              "Ration Card (रेशन कार्ड)",
              "Bank / Post Office Passbook",
              "Indian Passport",
              "Registered Rent Agreement"
            ]
          }
        ]
      },
      {
        "sid": "find",
        "lbl": "🔍 EPIC शोधा + e-EPIC PVC",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "नाव व मतदारसंघावरून हरवलेले Voter ID शोधणे आणि e-EPIC PVC देणे",
        "docIdLbl": "मतदारसंघ / गाव / बूथ नाव",
        "docIdPh": "उदा. इस्लामपूर / वाळवा",
        "docs": [
          "पूर्ण नाव, वडील/पतीचे नाव व जन्मतारीख",
          "विधानसभा मतदारसंघ व गाव"
        ],
        "docSlots": []
      },
      {
        "sid": "rep",
        "lbl": "🔄 हरवलेले PVC Replacement",
        "rate": 60,
        "mode": "no_pdf",
        "feeNote": "हरवलेले/खराब मतदार कार्ड पुन्हा मंगावणे (Form-8 Replacement)",
        "docIdLbl": "मतदार ओळखपत्र क्र. (EPIC No) *",
        "docIdPh": "उदा. XXXXXXXXXX",
        "docIdReq": true,
        "docs": [
          "EPIC नंबर",
          "आधार नंबर व लिंक मोबाईल (OTP)",
          "कार्ड डिलिव्हरी पत्ता"
        ],
        "docSlots": []
      }
    ],
    "rate": 50
  },
  {
    "id": "abha",
    "cat": "card",
    "ic": "🏥",
    "lbl": "ABHA कार्ड",
    "defMode": "no_pdf",
    "feeNote": "आयुष्मान भारत हेल्थ ID (ABHA) काढणे/प्रिंट",
    "docs": [
      "१२ अंकी आधार नंबर",
      "आधार लिंक मोबाईल (OTP)"
    ],
    "docSlots": [],
    "rate": 50
  },
  {
    "id": "satbara",
    "cat": "online",
    "ic": "📜",
    "lbl": "डिजिटल ७/१२",
    "defMode": "no_pdf",
    "feeNote": "डिजिटल उतारा, शोध व प्रिंट सेवा",
    "docs": [
      "जिल्हा, तालुका व गावाचे नाव",
      "जमीन गट क्र. / सर्व्हे क्र."
    ],
    "docSlots": [],
    "rate": 30
  },
  {
    "id": "aath_a",
    "cat": "online",
    "ic": "📒",
    "lbl": "डिजिटल ८-अ",
    "defMode": "no_pdf",
    "feeNote": "डिजिटल उतारा, शोध व प्रिंट सेवा",
    "docs": [
      "जिल्हा, तालुका व गावाचे नाव",
      "खाते क्रमांक / खातेदार नाव"
    ],
    "docSlots": [],
    "rate": 30
  },
  {
    "id": "npci",
    "cat": "online",
    "ic": "🏦",
    "lbl": "NPCI / बँक तपासणी",
    "defMode": "no_pdf",
    "feeNote": "आधार बँक सीडिंग (NPCI / DBT) स्टेटस व IFSC बँक शाखा तपशील",
    "docs": [
      "१२ अंकी आधार नंबर",
      "आधार लिंक मोबाईल (OTP)"
    ],
    "docSlots": [],
    "subOpts": [
      {
        "sid": "seed",
        "lbl": "🏦 NPCI आधार बँक सीडिंग चेक",
        "rate": 40,
        "mode": "no_pdf",
        "feeNote": "लाडकी बहीण / PM-KISAN साठी आधारशी कोणती बँक जोडलेली आहे ते तपासणे",
        "docs": [
          "१२ अंकी आधार नंबर",
          "आधार लिंक मोबाईल OTP"
        ],
        "docSlots": []
      },
      {
        "sid": "ifsc",
        "lbl": "🔍 IFSC बँक शाखा तपशील",
        "rate": 20,
        "mode": "no_pdf",
        "hideAad": true,
        "hideLmob": true,
        "feeNote": "११ अंकी IFSC कोडवरून बँक शाखा, पत्ता व MICR कोड तपशील",
        "docIdLbl": "११ अंकी IFSC कोड *",
        "docIdPh": "उदा. SBIN0000462",
        "docIdReq": true,
        "docs": [
          "बँकेचा ११ अंकी IFSC कोड"
        ],
        "docSlots": []
      }
    ],
    "rate": 40
  },
  {
    "id": "aadhaar",
    "cat": "card",
    "ic": "🪪",
    "lbl": "आधार सेवा / Cut",
    "defMode": "pdf",
    "feeNote": "e-Aadhaar PVC Cut, पत्ता बदल (Address Update), EID स्टेटस व PVC ऑर्डर",
    "docs": [
      "आधार क्र. / पावती",
      "लिंक मोबाईल (OTP साठी)"
    ],
    "docSlots": [
      {
        "k": "आधारपावती",
        "l": "🪪 जुने आधार / नोंदणी पावती *"
      }
    ],
    "subOpts": [
      {
        "sid": "cut",
        "lbl": "✂️ e-Aadhaar Download / PVC",
        "rate": 50,
        "mode": "pdf",
        "feeNote": "e-Aadhaar PDF किंवा आधार क्र. + OTP वरून PVC कटिंग कार्ड",
        "docs": [
          "आधार PDF किंवा आधार नंबर",
          "लिंक मोबाईल OTP"
        ],
        "docSlots": [
          {
            "k": "आधारपावती",
            "l": "🪪 जुने आधार / नोंदणी पावती *"
          }
        ]
      },
      {
        "sid": "addr",
        "lbl": "🏠 पत्ता बदल (Address Update)",
        "rate": 100,
        "mode": "no_pdf",
        "feeNote": "MyAadhaar पोर्टलवरून पत्ता दुरुस्ती ऑनलाइन सेवा",
        "docs": [
          "आधार लिंक मोबाईल (OTP)",
          "नवीन पत्ता पुरावा (वीजबिल / रेशन / मतदान / डोमिसाईल इ.)"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड (असल्यास ऐच्छिक)"
          },
          {
            "k": "पत्तापुरावा",
            "l": "🏠 नवीन पत्ता पुरावा निवडा *",
            "proofOpts": [
              "Ration Card (रेशन कार्ड)",
              "Voter ID Card (मतदार कार्ड)",
              "Electricity / Water / Gas Bill (वीजबिल)",
              "Domicile / Caste Certificate",
              "Bank / Post Office Passbook",
              "Marriage Certificate / Gazette",
              "Gramsevak / Head of Family Self-Declaration"
            ]
          }
        ]
      },
      {
        "sid": "eid",
        "lbl": "🔍 पावती (EID) स्टेटस / Print",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "२८ अंकी नोंदणी पावतीवरून नवीन आधार स्टेटस तपासणे व प्रिंट देणे",
        "docIdLbl": "२८ अंकी EID / SRN नंबर व तारीख-वेळ *",
        "docIdPh": "उदा. 1234/56789/00123 DDMMYYYY",
        "docIdReq": true,
        "docs": [
          "२८ अंकी EID / अपडेट SRN नंबर",
          "पावतीवर दिलेला मोबाईल नंबर (OTP)"
        ],
        "docSlots": []
      },
      {
        "sid": "pvc",
        "lbl": "📦 सरकारी PVC कार्ड ऑर्डर",
        "rate": 80,
        "mode": "no_pdf",
        "feeNote": "UIDAI स्पीड-पोस्ट PVC कार्ड ऑर्डर सेवा",
        "docs": [
          "१२ अंकी आधार नंबर",
          "कोणताही चालू मोबाईल नंबर (OTP साठी)"
        ],
        "docSlots": []
      },
      {
        "sid": "dl",
        "lbl": "📥 आधार नं. वरून e-Aadhaar Download",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "आधार क्र. + OTP वरून तात्काळ मूळ e-Aadhaar PDF डाउनलोड व प्रिंट",
        "docs": [
          "१२ अंकी आधार नंबर",
          "आधार लिंक मोबाईल OTP"
        ],
        "docSlots": []
      },
      {
        "sid": "docupd",
        "lbl": "📄 आधार Document Update (१० वर्षे जुने)",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "१० वर्षांपेक्षा जुन्या आधार कार्डवर ओळख व पत्ता पुरावा (POI/POA) अपडेट",
        "docs": [
          "१२ अंकी आधार नंबर व लिंक मोबाईल OTP",
          "ओळख पुरावा (PAN / Voter ID / शाळा दाखला)",
          "पत्ता पुरावा (वीजबिल / रेशन / डोमिसाईल)"
        ],
        "docSlots": [
          {
            "k": "POI",
            "l": "💳 ओळख पुरावा (PAN / Voter ID) *"
          },
          {
            "k": "POA",
            "l": "🏠 पत्ता पुरावा (वीजबिल / रेशन / दाखला) *"
          },
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड (असल्यास ऐच्छिक)"
          }
        ]
      }
    ],
    "rate": 50
  },
  {
    "id": "pan",
    "cat": "card",
    "ic": "🪪",
    "lbl": "e-PAN Print / Info",
    "defMode": "pdf",
    "feeNote": "e-PAN PDF Cut, PVC प्रिंट किंवा PAN क्र. वरून स्टेटस/तपशील तपासणी",
    "docs": [
      "PAN नंबर / e-PAN PDF",
      "जन्मतारीख"
    ],
    "docSlots": [
      {
        "k": "आधार",
        "l": "🪪 आधार कार्ड *"
      }
    ],
    "subOpts": [
      {
        "sid": "pvc",
        "lbl": "💳 e-PAN PDF → PVC Print",
        "rate": 50,
        "mode": "pdf",
        "feeNote": "तयार e-PAN PDF वरून स्मार्ट PVC कार्ड कट व प्रिंट",
        "docs": [
          "e-PAN PDF व पासवर्ड (जन्मतारीख DDMMYYYY)"
        ],
        "docSlots": [
          {
            "k": "PAN",
            "l": "💳 e-PAN PDF / कार्ड फोटो *"
          }
        ]
      },
      {
        "sid": "det",
        "lbl": "🔍 PAN नंबरवरून Details / लिंक चेक",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "PAN नंबरवरून नाव, सक्रिय स्थिती व आधार-PAN लिंक स्टेटस तपासणी",
        "docIdLbl": "१० अंकी PAN नंबर *",
        "docIdPh": "उदा. ABCDE1234F",
        "docIdReq": true,
        "docs": [
          "१० अंकी PAN नंबर",
          "जन्मतारीख व आधार नंबर"
        ],
        "docSlots": []
      }
    ],
    "rate": 50
  },
  {
    "id": "ayushman",
    "cat": "card",
    "ic": "🩺",
    "lbl": "आयुष्मान कार्ड",
    "defMode": "no_pdf",
    "feeNote": "PM-JAY आयुष्मान ५ लाख मोफत उपचार कार्ड (नवीन e-KYC / डाउनलोड)",
    "docs": [
      "१२ अंकी आधार नंबर व लिंक मोबाईल (OTP)",
      "१२ अंकी रेशन कार्ड नंबर"
    ],
    "docSlots": [],
    "rate": 50
  },
  {
    "id": "eshram",
    "cat": "card",
    "ic": "👷",
    "lbl": "e-Shram",
    "defMode": "no_pdf",
    "feeNote": "असंघटित कामगार e-Shram UAN कार्ड नोंदणी व डाउनलोड",
    "docs": [
      "१२ अंकी आधार नंबर व लिंक मोबाईल (OTP)",
      "बँक खाते क्र., IFSC व वारसाचे नाव"
    ],
    "docSlots": [],
    "rate": 50
  },
  {
    "id": "voterpvc",
    "cat": "card",
    "ic": "🗳️",
    "lbl": "Voter ID Print",
    "defMode": "pdf",
    "feeNote": "e-EPIC मतदार कार्ड डाउनलोड / PVC कटिंग",
    "docs": [
      "EPIC नंबर",
      "लिंक मोबाईल (OTP)"
    ],
    "docSlots": [
      {
        "k": "ओळख",
        "l": "🗳️ जुने मतदार कार्ड / स्लिप *"
      }
    ],
    "subOpts": [
      {
        "sid": "pvc",
        "lbl": "💳 तयार e-EPIC PDF → PVC Print",
        "rate": 50,
        "mode": "pdf",
        "feeNote": "तयार e-EPIC PDF चे स्मार्ट PVC कार्ड कट व प्रिंट",
        "docs": [
          "e-EPIC PDF किंवा स्पष्ट फोटो"
        ],
        "docSlots": [
          {
            "k": "ओळख",
            "l": "🗳️ जुने मतदार कार्ड / स्लिप *"
          }
        ]
      },
      {
        "sid": "dl",
        "lbl": "📥 EPIC नं. + OTP वरून e-EPIC Download",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "मतदार क्रमांक + लिंक मोबाईल OTP वरून तात्काळ e-EPIC PDF डाउनलोड व प्रिंट",
        "docIdLbl": "मतदार ओळखपत्र क्र. (EPIC No) *",
        "docIdPh": "उदा. XXXXXXXXXX",
        "docIdReq": true,
        "docs": [
          "EPIC नंबर",
          "लिंक मोबाईल (OTP)"
        ],
        "docSlots": []
      }
    ],
    "rate": 50
  },
  {
    "id": "rationcard",
    "cat": "card",
    "ic": "🍚",
    "lbl": "रेशन कार्ड सेवा",
    "defMode": "pdf",
    "feeNote": "रेशन PVC प्रिंट, नवीन नाव वाढवणे, नाव कमी करणे व e-KYC",
    "docs": [
      "१२ अंकी रेशन कार्ड नं.",
      "आधार नंबर"
    ],
    "docSlots": [
      {
        "k": "रेशन",
        "l": "🍚 रेशन कार्ड फोटो *"
      }
    ],
    "subOpts": [
      {
        "sid": "pvc",
        "lbl": "🍚 डिजिटल रेशन PVC Print",
        "rate": 50,
        "mode": "pdf",
        "feeNote": "RCMS रेशन पावती डाउनलोड व PVC स्मार्ट कार्ड प्रिंट",
        "docs": [
          "१२ अंकी रेशन कार्ड नं.",
          "आधार नंबर"
        ],
        "docSlots": [
          {
            "k": "रेशन",
            "l": "🍚 रेशन कार्ड फोटो *"
          }
        ]
      },
      {
        "sid": "add",
        "lbl": "➕ नवीन नाव वाढवणे",
        "rate": 150,
        "mode": "no_pdf",
        "feeNote": "लहान मूल / पत्नीचे नाव रेशन कार्डमध्ये जोडणे (ऑनलाइन अर्ज)",
        "docIdLbl": "१२ अंकी रेशन कार्ड नं. *",
        "docIdPh": "उदा. 27xxxxxxxxxx",
        "docIdReq": true,
        "docs": [
          "मूळ रेशन कार्ड",
          "नवीन सदस्याचे आधार कार्ड",
          "जन्म दाखला / विवाह प्रमाणपत्र / नाव कमी दाखला"
        ],
        "docSlots": [
          {
            "k": "रेशन",
            "l": "🍚 मूळ रेशन कार्ड *"
          },
          {
            "k": "आधार",
            "l": "🪪 नवीन सदस्याचे आधार *"
          },
          {
            "k": "नावपुरावा",
            "l": "📄 जन्म / विवाह / नाव कमी दाखला निवडा *",
            "proofOpts": [
              "Birth Certificate (बाळाचा जन्म दाखला)",
              "Marriage Certificate (लग्न दाखला)",
              "माहेरच्या रेशन कार्डवरून नाव कमी दाखला",
              "Aadhaar Card"
            ]
          }
        ]
      },
      {
        "sid": "del",
        "lbl": "➖ नाव कमी / विभक्त करणे",
        "rate": 100,
        "mode": "no_pdf",
        "feeNote": "रेशन कार्डमधून नाव कमी करणे किंवा विभक्त कार्ड अर्ज",
        "docIdLbl": "१२ अंकी रेशन नं. व कमी करायचे नाव *",
        "docIdPh": "रेशन नं. + सदस्याचे नाव",
        "docIdReq": true,
        "docs": [
          "मूळ रेशन कार्ड",
          "संबंधित सदस्याचे आधार कार्ड"
        ],
        "docSlots": [
          {
            "k": "रेशन",
            "l": "🍚 मूळ रेशन कार्ड *"
          },
          {
            "k": "आधार",
            "l": "🪪 सदस्याचे आधार कार्ड *"
          }
        ]
      },
      {
        "sid": "ekyc",
        "lbl": "📲 रेशन e-KYC / मो. लिंक",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "रेशन कार्ड आधार सीडिंग व मोबाईल नंबर अपडेट तपासणी",
        "docIdLbl": "१२ अंकी रेशन कार्ड नं. *",
        "docIdPh": "उदा. 27xxxxxxxxxx",
        "docIdReq": true,
        "docs": [
          "१२ अंकी रेशन कार्ड नं.",
          "सदस्याचा १२ अंकी आधार नंबर व मोबाईल OTP"
        ],
        "docSlots": [
          {
            "k": "रेशन",
            "l": "🍚 रेशन कार्ड फोटो (असल्यास ऐच्छिक)"
          },
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड फोटो (असल्यास ऐच्छिक)"
          }
        ]
      }
    ],
    "rate": 50
  },
  {
    "id": "rcdl",
    "cat": "card",
    "ic": "🚗",
    "lbl": "RC / DL वाहन सेवा",
    "defMode": "pdf",
    "feeNote": "RC/DL PVC प्रिंट, वाहन RC तपशील, DL नूतनीकरण व शिकाऊ लायसन्स",
    "docs": [
      "गाडी / DL नंबर",
      "जन्मतारीख"
    ],
    "docSlots": [
      {
        "k": "RC_DL",
        "l": "🚗 जुने RC / लायसन्स फोटो *"
      }
    ],
    "subOpts": [
      {
        "sid": "pvc",
        "lbl": "💳 RC / DL Smart PVC Print",
        "rate": 50,
        "mode": "pdf",
        "feeNote": "DigiLocker / mParivahan RC किंवा DL PDF चे PVC प्रिंट",
        "docs": [
          "गाडी / DL नंबर",
          "RC/DL PDF किंवा फोटो"
        ],
        "docSlots": [
          {
            "k": "RC_DL",
            "l": "🚗 जुने RC / लायसन्स फोटो *"
          }
        ]
      },
      {
        "sid": "rcdet",
        "lbl": "🚗 गाडी नं. वरून RC Download / Details",
        "rate": 50,
        "mode": "no_pdf",
        "hideAad": true,
        "hideLmob": true,
        "feeNote": "गाडी नंबर + चेसिस शेवटचे ५ अंक वरून Parivahan e-RC डाउनलोड",
        "docIdLbl": "गाडी नंबर + चेसिस/इंजिन शेवटचे ५ अंक *",
        "docIdPh": "उदा. MH10AB1234 • CH:56789",
        "docIdReq": true,
        "docs": [
          "गाडी रजिस्ट्रेशन नंबर",
          "चेसिस व इंजिन नंबरचे शेवटचे ५ अंक",
          "मालकाचा मोबाईल (OTP)"
        ],
        "docSlots": []
      },
      {
        "sid": "rcmob",
        "lbl": "📱 RC मध्ये मोबाईल नंबर Add / Update",
        "rate": 100,
        "mode": "no_pdf",
        "feeNote": "Parivahan पोर्टलवरून वाहन RC शी नवीन मोबाईल नंबर लिंक / अपडेट करणे",
        "docIdLbl": "गाडी रजिस्ट्रेशन नंबर *",
        "docIdPh": "उदा. MH10AB1234",
        "docIdReq": true,
        "docs": [
          "गाडी रजिस्ट्रेशन नंबर + चेसिस व इंजिन शेवटचे ५ अंक",
          "वाहन मालकाचे आधार नंबर व नवीन मोबाईल (OTP)"
        ],
        "docSlots": []
      },
      {
        "sid": "dlren",
        "lbl": "🪪 DL नूतनीकरण / पत्ता बदल",
        "rate": 350,
        "mode": "no_pdf",
        "feeNote": "Sarathi Parivahan DL Renewal / Address Change ऑनलाइन अर्ज सेवा",
        "docIdLbl": "ड्रायव्हिंग लायसन्स क्र. (DL No) *",
        "docIdPh": "उदा. MH10 20150012345",
        "docIdReq": true,
        "docs": [
          "जुने ड्रायव्हिंग लायसन्स",
          "आधार कार्ड व पासपोर्ट फोटो",
          "सही व Form-1A (वय ४०+ असल्यास)"
        ],
        "docSlots": [
          {
            "k": "DL",
            "l": "🪪 जुने ड्रायव्हिंग लायसन्स *"
          },
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
          },
          {
            "k": "फोटोसही",
            "l": "📷 पासपोर्ट फोटो व सही *"
          }
        ]
      },
      {
        "sid": "ll",
        "lbl": "📘 नवीन शिकाऊ लायसन्स (LL)",
        "rate": 500,
        "mode": "no_pdf",
        "feeNote": "नवीन Learning Licence (MCWG / LMV) पोर्टल अर्ज व स्लॉट/टेस्ट मार्गदर्शन",
        "docIdLbl": "वाहन प्रकार (उदा. दुचाकी+चारचाकी LMV) *",
        "docIdPh": "MCWG / LMV / ट्रॅक्टर",
        "docIdReq": true,
        "docs": [
          "आधार कार्ड (लिंक मोबाईल OTP)",
          "जन्म/वय पुरावा (LC / १०वी / जन्म दाखला)",
          "फोटो, सही व रक्तगट"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
          },
          {
            "k": "वयपुरावा",
            "l": "🏫 वय व पत्ता पुरावा निवडा *",
            "proofOpts": [
              "Birth Certificate (जन्म दाखला)",
              "Matriculation Certificate / Marksheet (दहावी)",
              "Aadhaar Card (आधार कार्ड)",
              "Indian Passport (पासपोर्ट)",
              "Driving License (ड्रायव्हिंग लायसन्स)",
              "शाळा सोडल्याचा दाखला (LC)"
            ]
          },
          {
            "k": "फोटोसही",
            "l": "📷 फोटो व पांढऱ्या कागदावर सही *"
          }
        ]
      },
      {
        "sid": "dlperm",
        "lbl": "🏁 पक्का ड्रायव्हिंग लायसन्स (Permanent DL)",
        "rate": 700,
        "mode": "no_pdf",
        "feeNote": "Learning Licence (३० दिवस पूर्ण) नंतर पक्का DL अर्ज व RTO टेस्ट स्लॉट बुकिंग",
        "docIdLbl": "Learning Licence क्र. (LL No.) *",
        "docIdPh": "उदा. MH10/0012345/2026",
        "docIdReq": true,
        "docs": [
          "शिकाऊ लायसन्स (LL) प्रत (३० दिवस पूर्ण)",
          "आधार कार्ड व लिंक मोबाईल OTP",
          "पासपोर्ट फोटो व पांढऱ्या कागदावर सही"
        ],
        "docSlots": [
          {
            "k": "LL",
            "l": "📘 Learning Licence (LL) प्रत *"
          },
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
          },
          {
            "k": "फोटोसही",
            "l": "📷 फोटो व सही *"
          }
        ]
      },
      {
        "sid": "challan",
        "lbl": "🚨 वाहन ई-चलान चेक/भरणे",
        "rate": 40,
        "mode": "no_pdf",
        "hideAad": true,
        "hideLmob": true,
        "feeNote": "वाहन नंबरवरून ट्रॅफिक ई-चलान तपासणी व पावती (दंड रक्कम वेगळी)",
        "docIdLbl": "गाडी नंबर + चेसिस शेवटचे ५ अंक *",
        "docIdPh": "उदा. MH10AB1234 • CH:56789",
        "docIdReq": true,
        "docs": [
          "गाडी रजिस्ट्रेशन नंबर",
          "चेसिस/इंजिन शेवटचे ५ अंक"
        ],
        "docSlots": []
      }
    ],
    "rate": 50
  },
  {
    "id": "income",
    "cat": "cert",
    "ic": "💰",
    "lbl": "उत्पन्न दाखला",
    "defMode": "no_pdf",
    "feeNote": "आपले सरकार १ वर्ष किंवा ३ वर्ष उत्पन्न दाखला",
    "docs": [
      "आधार कार्ड व रेशन कार्ड",
      "तलाठी उत्पन्न अहवाल / पगार स्लिप / ७/१२",
      "स्वयंघोषणापत्र व पासपोर्ट फोटो",
      "वीजबिल / घरपट्टी"
    ],
    "docSlots": [
      { "k": "आधार", "l": "🪪 आधार कार्ड *" },
      { "k": "रेशन", "l": "🍚 रेशन कार्ड *" },
      { "k": "उत्पन्नपुरावा", "l": "📄 तलाठी अहवाल / पगार स्लिप / ७-१२ *" },
      { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" },
      { "k": "स्वयंघोषणा", "l": "📝 स्वयंघोषणापत्र / वीजबिल" }
    ],
    "subOpts": [
      {
        "sid": "1yr",
        "lbl": "📄 १ वर्ष उत्पन्न दाखला",
        "rate": 80,
        "mode": "no_pdf",
        "feeNote": "आपले सरकार पोर्टल अर्ज व स्कॅनिंग सेवा (१ आर्थिक वर्ष)",
        "docs": [
          "आधार कार्ड व रेशन कार्ड",
          "तलाठी उत्पन्न अहवाल / पगार स्लिप / ७/१२",
          "स्वयंघोषणापत्र व पासपोर्ट फोटो",
          "वीजबिल / घरपट्टी"
        ],
        "docSlots": [
          { "k": "आधार", "l": "🪪 आधार कार्ड *" },
          { "k": "रेशन", "l": "🍚 रेशन कार्ड *" },
          { "k": "उत्पन्नपुरावा", "l": "📄 तलाठी अहवाल / पगार स्लिप / ७-१२ *" },
          { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" },
          { "k": "स्वयंघोषणा", "l": "📝 स्वयंघोषणापत्र / वीजबिल" }
        ]
      },
      {
        "sid": "3yr",
        "lbl": "📚 ३ वर्ष उत्पन्न (NCL/शिष्यवृत्ती)",
        "rate": 150,
        "mode": "no_pdf",
        "feeNote": "सलग ३ वर्षांचा एकत्रित उत्पन्न दाखला (नॉन-क्रिमिलेअर व ई-बीसीसाठी)",
        "docs": [
          "आधार कार्ड व रेशन कार्ड",
          "मागील ३ वर्षांचे तलाठी उत्पन्न अहवाल / ७-१२",
          "स्वयंघोषणापत्र व पासपोर्ट फोटो"
        ],
        "docSlots": [
          { "k": "आधार", "l": "🪪 आधार कार्ड *" },
          { "k": "रेशन", "l": "🍚 रेशन कार्ड *" },
          { "k": "३वर्षअहवाल", "l": "📄 ३ वर्षांचे तलाठी अहवाल / ७-१२ *" },
          { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" },
          { "k": "स्वयंघोषणा", "l": "📝 स्वयंघोषणापत्र / वीजबिल" }
        ]
      }
    ],
    "rate": 80
  },
  {
    "id": "domicile",
    "cat": "cert",
    "ic": "🏠",
    "lbl": "रहिवासी / डोमिसाईल",
    "defMode": "no_pdf",
    "showDecl": true,
    "feeNote": "महाराष्ट्रात १५ वर्षे वास्तव्य किंवा जन्म महाराष्ट्रात असणे आवश्यक",
    "customerBanner": "१८ वर्षांखालील (अल्पवयीन) अर्जदारासाठी: मुलाचा जन्म दाखला / बोनाफाईड + वडिलांचे आधार, रेशन कार्ड व १५ वर्षे वास्तव्य पुरावा जोडावा (घोषणापत्रावर पालकांची सही).",
    "docs": [
      "ग्रामपंचायत किंवा तलाठी यांचा रहिवासी दाखला (महत्त्वाचे)",
      "रेशन कार्ड (किंवा मागील १५ वर्षांतील लाईट बिल, घरपट्टी, ७/१२ किंवा ८-अ उतारा)",
      "वयाचा पुरावा (कोणताही एक): जन्म दाखला, शाळा सोडल्याचा दाखला (LC/TC), किंवा १० वीचे बोर्ड सर्टिफिकेट",
      "आधार कार्ड (अर्जदाराचे / १८ वर्षांखालील असल्यास वडिलांचे)",
      "स्वयंघोषणापत्र (Self-Declaration): साध्या कागदावर स्वतःची सही केलेले (स्टॅम्प पेपरची गरज नाही; अल्पवयीन असल्यास पालकांची सही)",
      "अर्जदाराचा पासपोर्ट साईज फोटो",
      "टीप (१८ वर्षांखालील मुले): मुलाचा जन्म दाखला किंवा शाळेचे बोनाफाईड + वडिलांचे आधार कार्ड, रेशन कार्ड व १५ वर्षांच्या वास्तव्याचा पुरावा"
    ],
    "docSlots": [
      { "k": "आधार", "l": "🪪 आधार कार्ड (अर्जदाराचे / अल्पवयीन असल्यास वडिलांचे) *" },
      {
        "k": "रहिवासी_दाखला",
        "l": "📜 ग्रामपंचायत किंवा तलाठी यांचा रहिवासी दाखला (महत्त्वाचे) *",
        "proofOpts": [
          "ग्रामपंचायत रहिवासी दाखला",
          "तलाठी रहिवासी दाखला"
        ]
      },
      {
        "k": "१५वर्षे_वास्तव्य_पुरावा",
        "l": "🏠 रेशन कार्ड किंवा मागील १५ वर्षांतील वास्तव्य पुरावा *",
        "proofOpts": [
          "रेशन कार्ड (Ration Card)",
          "मागील १५ वर्षांतील लाईट बिल (Electricity Bill)",
          "घरपट्टी पावती (House Tax)",
          "७/१२ किंवा ८-अ उतारा"
        ]
      },
      {
        "k": "वयाचा_पुरावा",
        "l": "🎂 वयाचा पुरावा (कोणताही एक) *",
        "proofOpts": [
          "जन्म दाखला (Birth Certificate)",
          "शाळा सोडल्याचा दाखला (LC / TC)",
          "१० वीचे बोर्ड सर्टिफिकेट (10th Passing/Marksheet)",
          "शाळेचे बोनाफाईड सर्टिफिकेट (अल्पवयीन मुलांसाठी)"
        ]
      },
      { "k": "फोटो", "l": "📷 अर्जदाराचा पासपोर्ट साईज फोटो *" },
      { "k": "स्वयंघोषणापत्र", "l": "📝 स्वयंघोषणापत्र (Self-Declaration — साध्या कागदावर सहीसह / अल्पवयीन असल्यास पालकांची सही) *" }
    ],
    "rate": 100
  },
  {
    "id": "caste",
    "cat": "cert",
    "ic": "🏛️",
    "lbl": "जातीचा दाखला",
    "defMode": "no_pdf",
    "showDecl": true,
    "feeNote": "SC/ST: १९५० पूर्वी • VJ/NT: १९६१ पूर्वी • OBC/SBC: १९६७ पूर्वीचा जातीचा पुरावा आवश्यक",
    "customerBanner": "प्रवर्ग पुरावा: SC/ST (१९५० पूर्वी), VJ/NT (१९६१ पूर्वी), OBC/SBC (१९६७ पूर्वी). विवाहित स्त्रीसाठी माहेरचे जातीचे पुरावे व लग्न नोंदणी प्रमाणपत्र / गॅझेट आवश्यक.",
    "docs": [
      "ओळख व पत्ता: अर्जदाराचे आधार कार्ड, रेशन कार्ड किंवा लाईट बिल, पासपोर्ट साईज फोटो",
      "अर्जदाराचा शाळा सोडल्याचा दाखला (LC) किंवा बोनाफाईड (जातीची नोंद असलेले)",
      "वडिलांचा शाळा सोडल्याचा दाखला (LC)",
      "आजोबा / पणजोबा / चुलते यांचा जुना पुरावा (१९५० / १९६१ / १९६७ पूर्वीचा — जुना LC, कोतवाल बुक नक्कल, गाव नमुना १४ किंवा जुना ७/१२ उतारा)",
      "वंशावळी (Family Tree) आणि शपथपत्र (Affidavit) — जुन्या पुराव्यातील व्यक्तीशी नाते दाखवण्यासाठी",
      "स्वयंघोषणापत्र (Self-Declaration) — अर्जदाराची किंवा पालकांची सही असलेले",
      "विवाहित स्त्री असल्यास: माहेरच्या (वडिलांच्या बाजूचे) जातीचे पुरावे व लग्न नोंदणी प्रमाणपत्र / नाव बदलाचे राजपत्र (Gazette)"
    ],
    "docSlots": [
      { "k": "आधार", "l": "🪪 अर्जदाराचे आधार कार्ड (ओळख पुरावा) *" },
      {
        "k": "पत्ता_पुरावा",
        "l": "🏠 रेशन कार्ड किंवा लाईट बिल (पत्त्याचा पुरावा) *",
        "proofOpts": [
          "रेशन कार्ड (Ration Card)",
          "लाईट बिल (Light Bill)"
        ]
      },
      { "k": "फोटो", "l": "📷 पासपोर्ट साईज फोटो *" },
      {
        "k": "अर्जदार_LC_बोनाफाईड",
        "l": "🏫 अर्जदाराचा शाळा सोडल्याचा दाखला (LC) किंवा बोनाफाईड *",
        "proofOpts": [
          "अर्जदाराचा शाळा सोडल्याचा दाखला (LC — जातीची नोंद असलेले)",
          "बोनाफाईड प्रमाणपत्र (जातीची नोंद असलेले)"
        ]
      },
      { "k": "वडिलांचा_LC", "l": "👨‍👦 वडिलांचा शाळा सोडल्याचा दाखला (LC) *" },
      {
        "k": "जुना_जातीचा_पुरावा",
        "l": "📜 आजोबा / पणजोबा / चुलते जुना पुरावा (१९५०/१९६१/१९६७ पूर्वीचा) *",
        "proofOpts": [
          "जुना शाळा दाखला (Old LC)",
          "कोतवाल बुक नक्कल",
          "गाव नमुना १४",
          "जुना ७/१२ उतारा (१९५०/६१/६७ पूर्वीचा)"
        ]
      },
      { "k": "वंशावळी_शपथपत्र", "l": "🌳 वंशावळी (Family Tree) आणि शपथपत्र (Affidavit) *" },
      { "k": "स्वयंघोषणापत्र", "l": "📝 स्वयंघोषणापत्र (Self-Declaration — सहीसह) *" },
      { "k": "विवाहित_माहेर_पुरावा", "l": "👰 विवाहित स्त्रीसाठी: माहेरचा जातीचा पुरावा व लग्न प्रमाणपत्र / गॅझेट (असल्यास)" }
    ],
    "rate": 150
  },
  {
    "id": "ncl",
    "cat": "cert",
    "ic": "📑",
    "lbl": "नॉन-क्रिमिलेअर (NCL - ३ वर्षे उत्पन्न)",
    "defMode": "no_pdf",
    "feeNote": "OBC/VJNT/SBC आरक्षण व प्रवेशासाठी नॉन-क्रिमिलेअर (३ वर्षे उत्पन्न पडताळणी)",
    "docs": [
      "अर्जदाराचा जातीचा दाखला",
      "मागील सलग ३ वर्षांचे उत्पन्न दाखले",
      "आधार कार्ड, रेशन कार्ड व ७/१२",
      "शाळा दाखला (LC) व फोटो"
    ],
    "docSlots": [
      {
        "k": "जातदाखला",
        "l": "🏛️ अर्जदाराचा जातीचा दाखला *"
      },
      {
        "k": "३वर्षउत्पन्न",
        "l": "💰 मागील ३ वर्षांचे उत्पन्न दाखले *"
      },
      {
        "k": "आधाररेशन",
        "l": "🪪 आधार कार्ड व रेशन कार्ड *"
      },
      {
        "k": "LC_७१२",
        "l": "🏫 शाळा दाखला (LC) व ७/१२"
      },
      {
        "k": "फोटो",
        "l": "📷 पासपोर्ट फोटो *"
      }
    ],
    "rate": 200
  },
  {
    "id": "non_criminal",
    "cat": "cert",
    "ic": "🛡️",
    "lbl": "पोलीस चारित्र्य दाखला (Non-Criminal / PCC)",
    "defMode": "no_pdf",
    "feeNote": "नोकरी, कंपनी किंवा पासपोर्टसाठी पोलीस चारित्र्य पडताळणी (Police Clearance Certificate)",
    "docs": [
      "पासपोर्ट साईझ फोटो व स्वाक्षरी (Photo & Signature)",
      "जन्माचा पुरावा: शाळा सोडल्याचा दाखला (LC / TC) किंवा जन्म दाखला",
      "ओळखपत्र व पत्त्याचा पुरावा (कोणतीही २ वेगळी कागदपत्रे: आधार कार्ड / मतदान ओळखपत्र Voter ID / पासपोर्ट / रेशन कार्ड / चालू वीज बिल / फोटो असलेले बँक पासबुक)",
      "मागणी पत्र (Company / Office Letter) — पत्र नसल्यास स्वतःचे स्वयंघोषणापत्र (Self-Declaration)",
      "दोन शेजाऱ्यांची माहिती (पडताळणीसाठी जवळच्या दोन शेजाऱ्यांची नावे, पत्ते व मोबाईल नंबर)"
    ],
    "docSlots": [
      {
        "k": "फोटो",
        "l": "📷 पासपोर्ट साईझ फोटो *"
      },
      {
        "k": "सही",
        "l": "✍️ अर्जदाराची स्वाक्षरी (Signature) *"
      },
      {
        "k": "जन्म_LC",
        "l": "🎂 जन्माचा पुरावा (शाळा सोडल्याचा दाखला LC/TC किंवा जन्म दाखला) *",
        "proofOpts": [
          "शाळा सोडल्याचा दाखला (LC / TC)",
          "जन्म दाखला (Birth Certificate)"
        ]
      },
      {
        "k": "ओळख_पत्ता_१",
        "l": "🪪 ओळखपत्र व पत्त्याचा पुरावा १ *",
        "proofOpts": [
          "आधार कार्ड (Aadhaar Card)",
          "मतदान ओळखपत्र (Voter ID)",
          "पासपोर्ट (Passport)",
          "रेशन कार्ड (Ration Card)",
          "चालू वीज बिल (Electricity Bill)",
          "बँक पासबुक (फोटो असलेले)"
        ]
      },
      {
        "k": "ओळख_पत्ता_२",
        "l": "🏠 ओळखपत्र व पत्त्याचा पुरावा २ (वेगळे कागदपत्र) *",
        "proofOpts": [
          "मतदान ओळखपत्र (Voter ID)",
          "चालू वीज बिल (Electricity Bill)",
          "रेशन कार्ड (Ration Card)",
          "बँक पासबुक (फोटो असलेले)",
          "पासपोर्ट (Passport)",
          "आधार कार्ड (Aadhaar Card)"
        ]
      },
      {
        "k": "मागणी_पत्र",
        "l": "📄 मागणी पत्र (Company / Office Letter) किंवा स्वयंघोषणापत्र *",
        "proofOpts": [
          "कंपनी / ऑफिस मागणी पत्र (Company / Office Letter)",
          "स्वयंघोषणापत्र (Self-Declaration — पत्र नसल्यास)"
        ]
      }
    ],
    "rate": 299
  },
  {
    "id": "mahila_shetkari",
    "cat": "cert",
    "ic": "👩‍🌾",
    "lbl": "महिला शेतकरी प्रमाणपत्र",
    "defMode": "no_pdf",
    "feeNote": "तलाठी / तहसील कार्यालय महिला शेतकरी प्रमाणपत्र अर्ज सेवा",
    "docs": [
      "आधार कार्ड व रेशन कार्ड",
      "जमिनीचा ७/१२ व ८-अ उतारा",
      "पती / वडिलांच्या नावाचा नाते पुरावा (रेशन कार्ड / लग्न दाखला)",
      "पासपोर्ट फोटो व स्वयंघोषणापत्र"
    ],
    "docSlots": [
      { "k": "आधार", "l": "🪪 आधार कार्ड *" },
      { "k": "७१२_८अ", "l": "📜 जमीन ७/१२ व ८-अ उतारा *" },
      { "k": "रेशन_नाते", "l": "📄 रेशन कार्ड / विवाह पुरावा *" },
      { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" }
    ],
    "rate": 50
  },
  {
    "id": "pashudhan_yojna",
    "cat": "online",
    "ic": "🐄",
    "lbl": "पशुधन योजना (Pashudhan Yojna)",
    "defMode": "no_pdf",
    "feeNote": "पशुधन योजना ऑनलाइन फॉर्म भरणे व अर्ज स्थिती तपासणी",
    "docs": [
      "Maha ID कार्ड / नंबर",
      "आधार कार्ड (१२ अंकी आधार नं. + लिंक मोबाईल)"
    ],
    "docSlots": [
      { "k": "MahaID", "l": "🆔 Maha ID कार्ड *" },
      { "k": "आधार", "l": "🪪 आधार कार्ड *" }
    ],
    "subOpts": [
      {
        "sid": "apply",
        "lbl": "📝 पशुधन योजना फॉर्म भरणे (नवीन अर्ज)",
        "rate": 200,
        "mode": "no_pdf",
        "feeNote": "पशुधन योजना ऑनलाइन फॉर्म भरणे",
        "docs": [
          "Maha ID कार्ड / नंबर",
          "आधार कार्ड (१२ अंकी आधार नं. + लिंक मोबाईल)"
        ],
        "docSlots": [
          { "k": "MahaID", "l": "🆔 Maha ID कार्ड *" },
          { "k": "आधार", "l": "🪪 आधार कार्ड *" }
        ]
      },
      {
        "sid": "status",
        "lbl": "🔍 Pashudhan Yojna Status Check",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "पशुधन योजना अर्जाची स्थिती तपासणे (Status Check)",
        "docs": [
          "आधार कार्ड किंवा Maha ID कार्ड"
        ],
        "docSlots": [
          {
            "k": "आधार_किंवा_MahaID",
            "l": "🪪 आधार कार्ड किंवा Maha ID कार्ड *",
            "proofOpts": ["आधार कार्ड (Aadhaar Card)", "Maha ID कार्ड"]
          }
        ]
      }
    ],
    "rate": 200
  },
  {
    "id": "idautocut",
    "cat": "card",
    "ic": "✂️",
    "lbl": "ID Auto-Cut",
    "defMode": "pdf",
    "feeNote": "कोणत्याही कार्डचा ३०० DPI PVC कट",
    "docs": [
      "मूळ PDF किंवा साफ फोटो"
    ],
    "docSlots": [
      {
        "k": "मूळकार्ड",
        "l": "✂️ कार्ड पुढचा व मागचा फोटो"
      }
    ],
    "rate": 50
  },
  {
    "id": "a4combo",
    "cat": "card",
    "ic": "📦",
    "lbl": "A4 Combo",
    "defMode": "pdf",
    "feeNote": "एका कुटुंबाची मल्टी-कार्ड A4 शीट",
    "docs": [
      "मूळ कार्ड्स PDF / फोटो"
    ],
    "docSlots": [
      {
        "k": "कार्ड्स",
        "l": "📦 कुटुंब कार्ड्स PDF / फोटो"
      }
    ],
    "rate": 50
  },
  {
    "id": "shopact",
    "cat": "biz",
    "ic": "🏪",
    "lbl": "Shop Act (गुमास्ता)",
    "defMode": "no_pdf",
    "feeNote": "महाराष्ट्र कामगार पोर्टल अर्ज व गुमास्ता प्रमाणपत्र",
    "docs": [
      "मालकाचे आधार कार्ड व PAN कार्ड",
      "दुकानाचा बाहेरील फोटो (नावाच्या पाटीसह)",
      "दुकान वीजबिल / भाडेकरार (Rent Agreement)",
      "पासपोर्ट फोटो व सही"
    ],
    "docSlots": [
      {
        "k": "आधार",
        "l": "🪪 मालकाचे आधार कार्ड *"
      },
      {
        "k": "PAN",
        "l": "💳 मालकाचे PAN कार्ड *"
      },
      {
        "k": "दुकानफोटो",
        "l": "🏪 दुकानाचा पाटीसह फोटो (Shop Photo) *"
      },
      {
        "k": "फोटो",
        "l": "📷 अर्जदाराचा पासपोर्ट फोटो *"
      },
      {
        "k": "सही",
        "l": "✍️ अर्जदाराची सही (Signature) *"
      },
      {
        "k": "जागापुरावा",
        "l": "⚡ वीजबिल / भाडेकरार (असल्यास)"
      }
    ],
    "rate": 250
  },
  {
    "id": "udyam",
    "cat": "biz",
    "ic": "🏭",
    "lbl": "Udyam / MSME",
    "defMode": "no_pdf",
    "feeNote": "केंद्र शासन Udyam नोंदणी व डिजिटल प्रमाणपत्र",
    "docs": [
      "मालकाचे १२ अंकी आधार नंबर + OTP",
      "PAN नंबर व बँक खाते तपशील (IFSC)",
      "व्यवसायाचे नाव, पत्ता व सुरुवात तारीख"
    ],
    "docSlots": [],
    "rate": 150
  },
  {
    "id": "fssai",
    "cat": "biz",
    "ic": "🍲",
    "lbl": "FSSAI फूड लायसन्स",
    "defMode": "no_pdf",
    "feeNote": "FSSAI नोंदणी फॉर्म, वर्षनिहाय कालावधी निवड व दस्तऐवज अपलोड सेवा",
    "docs": [
      "आधार कार्ड व PAN कार्ड",
      "पासपोर्ट साईज फोटो",
      "दुकानाचा पत्ता पुरावा (वीजबिल / भाडेकरार)",
      "खाद्य व्यवसाय प्रकार (किराणा/हॉटेल/डेअरी) व कालावधी (१ ते ५ वर्षे)"
    ],
    "docSlots": [
      {
        "k": "आधार_PAN",
        "l": "🪪 आधार व PAN कार्ड *"
      },
      {
        "k": "फोटो",
        "l": "📷 पासपोर्ट फोटो *"
      },
      {
        "k": "जागापुरावा",
        "l": "⚡ वीजबिल / भाडेकरार *"
      }
    ],
    "subOpts": [
      {
        "sid": "yr1_2",
        "lbl": "📅 1 व 2 वर्षे लायसन्स (1 & 2 Years)",
        "rate": 399,
        "mode": "no_pdf",
        "feeNote": "१ किंवा २ वर्षांसाठी FSSAI बेसिक फूड लायसन्स नोंदणी",
        "docs": [
          "आधार कार्ड व PAN कार्ड",
          "पासपोर्ट साईज फोटो",
          "दुकानाचा पत्ता पुरावा (वीजबिल / भाडेकरार)"
        ],
        "docSlots": [
          { "k": "आधार_PAN", "l": "🪪 आधार व PAN कार्ड *" },
          { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" },
          { "k": "जागापुरावा", "l": "⚡ वीजबिल / भाडेकरार *" }
        ]
      },
      {
        "sid": "yr3",
        "lbl": "📅 3 वर्षे लायसन्स (3 Years)",
        "rate": 599,
        "mode": "no_pdf",
        "feeNote": "३ वर्षांसाठी FSSAI बेसिक फूड लायसन्स नोंदणी",
        "docs": [
          "आधार कार्ड व PAN कार्ड",
          "पासपोर्ट साईज फोटो",
          "दुकानाचा पत्ता पुरावा (वीजबिल / भाडेकरार)"
        ],
        "docSlots": [
          { "k": "आधार_PAN", "l": "🪪 आधार व PAN कार्ड *" },
          { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" },
          { "k": "जागापुरावा", "l": "⚡ वीजबिल / भाडेकरार *" }
        ]
      },
      {
        "sid": "yr4",
        "lbl": "📅 4 वर्षे लायसन्स (4 Years)",
        "rate": 799,
        "mode": "no_pdf",
        "feeNote": "४ वर्षांसाठी FSSAI बेसिक फूड लायसन्स नोंदणी",
        "docs": [
          "आधार कार्ड व PAN कार्ड",
          "पासपोर्ट साईज फोटो",
          "दुकानाचा पत्ता पुरावा (वीजबिल / भाडेकरार)"
        ],
        "docSlots": [
          { "k": "आधार_PAN", "l": "🪪 आधार व PAN कार्ड *" },
          { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" },
          { "k": "जागापुरावा", "l": "⚡ वीजबिल / भाडेकरार *" }
        ]
      },
      {
        "sid": "yr5",
        "lbl": "📅 5 वर्षे लायसन्स (5 Years)",
        "rate": 999,
        "mode": "no_pdf",
        "feeNote": "५ वर्षांसाठी FSSAI बेसिक फूड लायसन्स नोंदणी",
        "docs": [
          "आधार कार्ड व PAN कार्ड",
          "पासपोर्ट साईज फोटो",
          "दुकानाचा पत्ता पुरावा (वीजबिल / भाडेकरार)"
        ],
        "docSlots": [
          { "k": "आधार_PAN", "l": "🪪 आधार व PAN कार्ड *" },
          { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" },
          { "k": "जागापुरावा", "l": "⚡ वीजबिल / भाडेकरार *" }
        ]
      }
    ],
    "rate": 399
  },
  {
    "id": "gst",
    "cat": "biz",
    "ic": "🧾",
    "lbl": "GST नोंदणी (GST Registration)",
    "defMode": "no_pdf",
    "docIdLbl": "PAN कार्ड नंबर (१० अंकी) *",
    "docIdPh": "उदा. ABCDE1234F",
    "docIdReq": true,
    "feeNote": "नवीन GST नोंदणी अर्ज, कागदपत्रे अपलोड व GSTIN प्रमाणपत्र",
    "docs": [
      "अर्जदाराचे PAN कार्ड व आधार कार्ड (OTP साठी मोबाईल लिंक)",
      "पासपोर्ट साईज फोटो, ई-मेल आयडी व मोबाईल नंबर",
      "व्यवसाय जागा पत्ता पुरावा (वीजबिल / मालकी कागदपत्र / कर पावती / भाडेकरार / म्युनिसिपल खाता)",
      "दुकान किंवा ऑफिसचा GPS लोकेशन मॅप फोटो",
      "बँक कॅन्सल चेक किंवा पासबुक पहिले पान / बँक स्टेटमेंट"
    ],
    "docSlots": [
      {
        "k": "PAN",
        "l": "💳 अर्जदाराचे PAN कार्ड *"
      },
      {
        "k": "आधार",
        "l": "🪪 अर्जदाराचे आधार कार्ड *"
      },
      {
        "k": "व्यवसाय_पत्ता",
        "l": "🏠 व्यवसाय जागा पत्ता पुरावा *",
        "proofOpts": [
          "वीजबिल (Electricity Bill)",
          "मालकी हक्क कागदपत्र (Legal Ownership Document)",
          "कर पावती (Tax Paid Receipt)",
          "भाडेकरार (Rent / Lease Agreement)",
          "म्युनिसिपल खाता उतारा (Municipal Khata Copy)"
        ]
      },
      {
        "k": "GPS_फोटो",
        "l": "📍 दुकान / ऑफिस GPS मॅप फोटो *"
      },
      {
        "k": "फोटो",
        "l": "📷 अर्जदाराचा पासपोर्ट फोटो (ऐच्छिक)"
      },
      {
        "k": "बँक_पुरावा",
        "l": "🏦 कॅन्सल चेक / बँक पासबुक (ऐच्छिक)"
      }
    ],
    "rate": 1499
  },
  {
    "id": "gazette",
    "cat": "cert",
    "ic": "📰",
    "lbl": "राजपत्र (Gazetted Certificate)",
    "defMode": "no_pdf",
    "feeNote": "महाराष्ट्र शासन राजपत्र नाव बदल / धर्म बदल / दुरुस्ती (Open/OBC: ₹1000 • Backward: ₹750)",
    "customerBanner": "महत्त्वाची सूचना: (१) मागासवर्गीय सवलतीसाठी (SBC/ST/VJ/SC/NT - ₹७५०) जात प्रमाणपत्र अपलोड अनिवार्य आहे. (२) अर्जदार १८ वर्षांखालील (Minor) असल्यास वय पुरावा (जन्म दाखला / LC / बोनाफाईड) अनिवार्य आहे. (३) सर्व कागदपत्रे स्पष्ट JPG/PNG/PDF स्वरूपात जोडा.",
    "templates": [
      {
        "title": "गॅझेट बाँड फॉर्मेट (Ladies / Gents)",
        "desc": "प्रौढ व्यक्तींसाठी नाव बदल प्रतिज्ञापत्र",
        "type": "DOCX",
        "url": "/forms/gazette_bond_adult.docx",
        "fileName": "gazette_bond_adult.docx"
      },
      {
        "title": "गॅझेट बाँड फॉर्मेट (मायनर - Regular)",
        "desc": "१८ वर्षांखालील मुलांसाठी नियमित प्रतिज्ञापत्र",
        "type": "DOCX",
        "url": "/forms/gazette_bond_minor_regular.docx",
        "fileName": "gazette_bond_minor_regular.docx"
      },
      {
        "title": "गॅझेट बाँड फॉर्मेट (मायनर - English Change)",
        "desc": "इंग्रजी स्पेलिंग व नाव बदल प्रतिज्ञापत्र",
        "type": "DOCX",
        "url": "/forms/gazette_bond_minor_english.docx",
        "fileName": "gazette_bond_minor_english.docx"
      },
      {
        "title": "लग्नपत्रिका / विवाह नोंद फॉर्मेट",
        "desc": "विवाहानंतर नाव बदल प्रतिज्ञापत्र फॉर्मेट",
        "type": "DOCX",
        "url": "/forms/gazette_marriage_card_format.docx",
        "fileName": "gazette_marriage_card_format.docx"
      },
      {
        "title": "Name Change Application Form",
        "desc": "Official Departmental Application Form (English)",
        "type": "PDF",
        "url": "/forms/NameChangeAppFormEng.pdf",
        "fileName": "NameChangeAppFormEng.pdf"
      }
    ],
    "docs": [
      "अर्जदाराचा पासपोर्ट साईज फोटो (Upload Photo - JPG/PNG/WEBP)",
      "स्वाक्षरी केलेले घोषणापत्र (Declaration Document - PDF/JPG)",
      "ओळखपत्र पुरावा (Photo Proof: आधार कार्ड / PAN कार्ड / पासपोर्ट / ड्रायव्हिंग लायसन्स / मतदार ओळखपत्र)",
      "पत्ता पुरावा (Address Proof: आधार कार्ड / वीजबिल / रेशन कार्ड / रहिवासी दाखला)",
      "कायदेशीर पुरावा (Legal Document: प्रतिज्ञापत्र / शाळा दाखला / जन्म दाखला / विवाह नोंद किंवा लग्नपत्रिका)",
      "वय पुरावा (१८ वर्षांखालील मायनर असल्यास: जन्म दाखला किंवा LC/बोनाफाईड अनिवार्य)",
      "जात प्रमाणपत्र (Backward: SBC/ST/VJ/SC/NT प्रवर्गाच्या ₹७५० सवलतीसाठी अनिवार्य)"
    ],
    "docSlots": [
      {
        "k": "फोटो",
        "l": "📷 अर्जदाराचा पासपोर्ट साईज फोटो (Upload Photo) *",
        "accept": "image/jpeg,image/png,image/webp"
      },
      {
        "k": "घोषणापत्र",
        "l": "📝 स्वाक्षरी घोषणापत्र (Declaration Document) *"
      },
      {
        "k": "ओळखपत्र",
        "l": "🪪 ओळखपत्र पुरावा (Photo Proof) *",
        "proofOpts": [
          "Aadhar Card (आधार कार्ड)",
          "Pan Card (पॅन कार्ड)",
          "Passport (पासपोर्ट)",
          "Driving Licence (ड्रायव्हिंग लायसन्स)",
          "Election Card (मतदार ओळखपत्र)"
        ]
      },
      {
        "k": "पत्ता_पुरावा",
        "l": "🏠 पत्ता पुरावा (Address Proof) *",
        "proofOpts": [
          "Aadhar Card (आधार कार्ड)",
          "Electricity Bill (वीजबिल)",
          "Ration Card (रेशन कार्ड)",
          "Domicile Certificate (रहिवासी दाखला)"
        ]
      },
      {
        "k": "कायदेशीर_पुरावा",
        "l": "📜 कायदेशीर पुरावा (Legal Document Proof) *",
        "proofOpts": [
          "Affidavit (नाव बदल प्रतिज्ञापत्र / बाँड)",
          "Marriage Certificate / Invitation Card (विवाह नोंदणी / लग्नपत्रिका)",
          "Leaving Certificate (शाळा सोडल्याचा दाखला - LC)",
          "Birth Certificate (जन्म दाखला)"
        ]
      },
      {
        "k": "वय_पुरावा",
        "l": "🎂 वय पुरावा (१८ वर्षांखालील मायनर असल्यास अनिवार्य)",
        "proofOpts": [
          "Birth Certificate (जन्म दाखला)",
          "LC/Bonafide Certificate (शाळा दाखला / बोनाफाईड)"
        ]
      },
      {
        "k": "इतर_कागदपत्रे",
        "l": "📎 इतर कागदपत्रे (Other Documents - ऐच्छिक)"
      }
    ],
    "subOpts": [
      {
        "sid": "open",
        "lbl": "📄 Open / OBC Category",
        "rate": 1000,
        "mode": "no_pdf",
        "feeNote": "Open / OBC प्रवर्गासाठी महाराष्ट्र शासन राजपत्र (Name Change) अर्ज — शुल्क ₹1000",
        "docs": [
          "अर्जदाराचा पासपोर्ट साईज फोटो (Upload Photo - JPG/PNG/WEBP)",
          "स्वाक्षरी केलेले घोषणापत्र (Declaration Document)",
          "ओळखपत्र पुरावा (Photo Proof: आधार / PAN / पासपोर्ट / ड्रायव्हिंग लायसन्स / मतदार कार्ड)",
          "पत्ता पुरावा (Address Proof: आधार कार्ड / वीजबिल / रेशन कार्ड / रहिवासी दाखला)",
          "कायदेशीर पुरावा (Affidavit / विवाह नोंद / लग्नपत्रिका / LC / जन्म दाखला)",
          "वय पुरावा (१८ वर्षांखालील मायनर असल्यास जन्म दाखला किंवा LC/बोनाफाईड अनिवार्य)"
        ],
        "docSlots": [
          {
            "k": "फोटो",
            "l": "📷 अर्जदाराचा पासपोर्ट साईज फोटो (Upload Photo) *",
            "accept": "image/jpeg,image/png,image/webp"
          },
          {
            "k": "घोषणापत्र",
            "l": "📝 स्वाक्षरी घोषणापत्र (Declaration Document) *"
          },
          {
            "k": "ओळखपत्र",
            "l": "🪪 ओळखपत्र पुरावा (Photo Proof) *",
            "proofOpts": [
              "Aadhar Card (आधार कार्ड)",
              "Pan Card (पॅन कार्ड)",
              "Passport (पासपोर्ट)",
              "Driving Licence (ड्रायव्हिंग लायसन्स)",
              "Election Card (मतदार ओळखपत्र)"
            ]
          },
          {
            "k": "पत्ता_पुरावा",
            "l": "🏠 पत्ता पुरावा (Address Proof) *",
            "proofOpts": [
              "Aadhar Card (आधार कार्ड)",
              "Electricity Bill (वीजबिल)",
              "Ration Card (रेशन कार्ड)",
              "Domicile Certificate (रहिवासी दाखला)"
            ]
          },
          {
            "k": "कायदेशीर_पुरावा",
            "l": "📜 कायदेशीर पुरावा (Legal Document Proof) *",
            "proofOpts": [
              "Affidavit (नाव बदल प्रतिज्ञापत्र / बाँड)",
              "Marriage Certificate / Invitation Card (विवाह नोंदणी / लग्नपत्रिका)",
              "Leaving Certificate (शाळा सोडल्याचा दाखला - LC)",
              "Birth Certificate (जन्म दाखला)"
            ]
          },
          {
            "k": "वय_पुरावा",
            "l": "🎂 वय पुरावा (१८ वर्षांखालील मायनर असल्यास अनिवार्य)",
            "proofOpts": [
              "Birth Certificate (जन्म दाखला)",
              "LC/Bonafide Certificate (शाळा दाखला / बोनाफाईड)"
            ]
          },
          {
            "k": "इतर_कागदपत्रे",
            "l": "📎 इतर कागदपत्रे (Other Documents - ऐच्छिक)"
          }
        ]
      },
      {
        "sid": "backward",
        "lbl": "🏷️ Backward (SBC / ST / VJ / SC / NT)",
        "rate": 750,
        "mode": "no_pdf",
        "feeNote": "मागासवर्गीय सवलत (SBC/ST/VJ/SC/NT) राजपत्र (Name Change) अर्ज — शुल्क ₹750 (जात प्रमाणपत्र अनिवार्य)",
        "docs": [
          "अर्जदाराचा पासपोर्ट साईज फोटो (Upload Photo - JPG/PNG/WEBP)",
          "स्वाक्षरी केलेले घोषणापत्र (Declaration Document)",
          "ओळखपत्र व पत्ता पुरावा (आधार / PAN / पासपोर्ट / ड्रायव्हिंग लायसन्स / वीजबिल)",
          "कायदेशीर पुरावा (Affidavit / विवाह नोंद / लग्नपत्रिका / LC / जन्म दाखला)",
          "जात प्रमाणपत्र / Caste Proof (SBC/ST/VJ/SC/NT सवलतीसाठी अनिवार्य)",
          "वय पुरावा (१८ वर्षांखालील मायनर असल्यास जन्म दाखला किंवा LC/बोनाफाईड अनिवार्य)"
        ],
        "docSlots": [
          {
            "k": "फोटो",
            "l": "📷 अर्जदाराचा पासपोर्ट साईज फोटो (Upload Photo) *",
            "accept": "image/jpeg,image/png,image/webp"
          },
          {
            "k": "घोषणापत्र",
            "l": "📝 स्वाक्षरी घोषणापत्र (Declaration Document) *"
          },
          {
            "k": "ओळखपत्र",
            "l": "🪪 ओळखपत्र पुरावा (Photo Proof) *",
            "proofOpts": [
              "Aadhar Card (आधार कार्ड)",
              "Pan Card (पॅन कार्ड)",
              "Passport (पासपोर्ट)",
              "Driving Licence (ड्रायव्हिंग लायसन्स)",
              "Election Card (मतदार ओळखपत्र)"
            ]
          },
          {
            "k": "पत्ता_पुरावा",
            "l": "🏠 पत्ता पुरावा (Address Proof) *",
            "proofOpts": [
              "Aadhar Card (आधार कार्ड)",
              "Electricity Bill (वीजबिल)",
              "Ration Card (रेशन कार्ड)",
              "Domicile Certificate (रहिवासी दाखला)"
            ]
          },
          {
            "k": "कायदेशीर_पुरावा",
            "l": "📜 कायदेशीर पुरावा (Legal Document Proof) *",
            "proofOpts": [
              "Affidavit (नाव बदल प्रतिज्ञापत्र / बाँड)",
              "Marriage Certificate / Invitation Card (विवाह नोंदणी / लग्नपत्रिका)",
              "Leaving Certificate (शाळा सोडल्याचा दाखला - LC)",
              "Birth Certificate (जन्म दाखला)"
            ]
          },
          {
            "k": "जात_प्रमाणपत्र",
            "l": "📋 जात प्रमाणपत्र / Caste Proof (SBC/ST/VJ/SC/NT) *"
          },
          {
            "k": "वय_पुरावा",
            "l": "🎂 वय पुरावा (१८ वर्षांखालील मायनर असल्यास अनिवार्य)",
            "proofOpts": [
              "Birth Certificate (जन्म दाखला)",
              "LC/Bonafide Certificate (शाळा दाखला / बोनाफाईड)"
            ]
          },
          {
            "k": "इतर_कागदपत्रे",
            "l": "📎 इतर कागदपत्रे (Other Documents - ऐच्छिक)"
          }
        ]
      }
    ],
    "rate": 1000
  },
  {
    "id": "gst_return",
    "cat": "biz",
    "ic": "📑",
    "lbl": "GST रिटर्न (GST Return Filing)",
    "defMode": "no_pdf",
    "docIdLbl": "१५ अंकी GSTIN नंबर *",
    "docIdPh": "उदा. 27ABCDE1234F1Z5",
    "docIdReq": true,
    "feeNote": "मासिक / त्रैमासिक GST रिटर्न फायलिंग (GSTR-1, GSTR-3B, CMP-08 व NIL रिटर्न)",
    "docs": [
      "१५ अंकी GSTIN नंबर व कर कालावधी (महिना / तिमाही)",
      "GSTR-1 विक्री बिले / इनव्हॉइस समरी (PDF / फोटो / Excel)",
      "GSTR-3B खरेदी बिले व ITC तपशील (PDF / फोटो / Excel)",
      "बँक स्टेटमेंट / इतर संबंधित कागदपत्रे (असल्यास)"
    ],
    "docSlots": [
      {
        "k": "GSTR1_विक्री",
        "l": "📊 GSTR-1 विक्री बिले / समरी (PDF / Photo / Excel) *",
        "accept": "application/pdf,image/*,.xls,.xlsx,.csv"
      },
      {
        "k": "GSTR3B_खरेदी",
        "l": "🧾 GSTR-3B खरेदी व ITC समरी (Regular साठी)",
        "accept": "application/pdf,image/*,.xls,.xlsx,.csv"
      },
      {
        "k": "बँक_इतर",
        "l": "🏦 बँक स्टेटमेंट / इतर कागदपत्रे (ऐच्छिक)",
        "accept": "application/pdf,image/*,.xls,.xlsx,.csv"
      }
    ],
    "subOpts": [
      {
        "sid": "regular",
        "lbl": "📊 Regular / Quarterly (GSTR-1 + 3B)",
        "rate": 399,
        "mode": "no_pdf",
        "feeNote": "मासिक / त्रैमासिक GSTR-1, GSTR-3B व CMP-08 रिटर्न फायलिंग",
        "docs": [
          "१५ अंकी GSTIN नंबर व कर कालावधी",
          "GSTR-1 विक्री बिले / समरी (PDF / फोटो / Excel)",
          "GSTR-3B खरेदी बिले व ITC तपशील",
          "बँक स्टेटमेंट / इतर कागदपत्रे (असल्यास)"
        ],
        "docSlots": [
          { "k": "GSTR1_विक्री", "l": "📊 GSTR-1 विक्री बिले / समरी (PDF / Photo / Excel) *", "accept": "application/pdf,image/*,.xls,.xlsx,.csv" },
          { "k": "GSTR3B_खरेदी", "l": "🧾 GSTR-3B खरेदी व ITC समरी (Regular साठी)", "accept": "application/pdf,image/*,.xls,.xlsx,.csv" },
          { "k": "बँक_इतर", "l": "🏦 बँक स्टेटमेंट / इतर कागदपत्रे (ऐच्छिक)", "accept": "application/pdf,image/*,.xls,.xlsx,.csv" }
        ]
      },
      {
        "sid": "nil",
        "lbl": "📄 NIL Return (शून्य व्यवहार रिटर्न)",
        "rate": 199,
        "mode": "no_pdf",
        "feeNote": "व्यवहार नसलेल्या महिन्याचा / तिमाहीचा NIL GST रिटर्न (फक्त GSTIN व कालावधी)",
        "docs": [
          "१५ अंकी GSTIN नंबर व कर कालावधी (महिना / तिमाही)",
          "ई-मेल आयडी व पोर्टल OTP (जुनी पावती असल्यास ऐच्छिक)"
        ],
        "docSlots": [
          {
            "k": "GST_तपशील",
            "l": "📄 जुनी पावती / मागील रिटर्न कॉपी (असल्यास)",
            "accept": "application/pdf,image/*,.xls,.xlsx,.csv"
          }
        ]
      }
    ],
    "rate": 399
  },
  {
    "id": "itr",
    "cat": "biz",
    "ic": "📊",
    "lbl": "ITR फाइलिंग (ITR Application)",
    "defMode": "no_pdf",
    "docIdLbl": "१० अंकी PAN नंबर *",
    "docIdPh": "उदा. ABCDE1234F",
    "docIdReq": true,
    "feeNote": "इन्कम टॅक्स रिटर्न (ITR-1 / ITR-4) ई-फायलिंग, 26AS/AIS तपासणी व ई-व्हेरिफिकेशन",
    "docs": [
      "PAN कार्ड व आधार कार्ड (लिंक मोबाईलसह)",
      "वार्षिक बँक स्टेटमेंट (१ एप्रिल ते ३१ मार्च - मुख्य रिफंड खाते + इतर खाती)",
      "Form 16 / पगार स्लिप / व्यवसाय उत्पन्न व खर्च हिशोब",
      "बँक खाते क्र., IFSC कोड व गुंतवणूक पुरावे (LIC / PPF / कर्ज व्याज इ.)"
    ],
    "docSlots": [
      {
        "k": "PAN",
        "l": "💳 अर्जदाराचे PAN कार्ड *"
      },
      {
        "k": "आधार",
        "l": "🪪 अर्जदाराचे आधार कार्ड *"
      },
      {
        "k": "बँक_स्टेटमेंट",
        "l": "🏦 बँक स्टेटमेंट (१ एप्रिल - ३१ मार्च) PDF *"
      },
      {
        "k": "Form16_इतर",
        "l": "📄 Form 16 / गुंतवणूक / इतर पुरावे (ऐच्छिक)"
      }
    ],
    "subOpts": [
      {
        "sid": "itr1",
        "lbl": "💼 पगारदार / इतर उत्पन्न (ITR-1)",
        "rate": 499,
        "mode": "no_pdf",
        "feeNote": "पगारदार व व्याज उत्पन्नासाठी ITR-1 ई-फायलिंग",
        "docs": [
          "PAN कार्ड व आधार कार्ड (लिंक मोबाईलसह)",
          "वार्षिक बँक स्टेटमेंट (१ एप्रिल ते ३१ मार्च)",
          "Form 16 / पगार स्लिप व गुंतवणूक पुरावे (असल्यास)"
        ],
        "docSlots": [
          { "k": "PAN", "l": "💳 अर्जदाराचे PAN कार्ड *" },
          { "k": "आधार", "l": "🪪 अर्जदाराचे आधार कार्ड *" },
          { "k": "बँक_स्टेटमेंट", "l": "🏦 बँक स्टेटमेंट (१ एप्रिल - ३१ मार्च) PDF *" },
          { "k": "Form16_इतर", "l": "📄 Form 16 / पगार स्लिप / गुंतवणूक पुरावे (असल्यास)" }
        ]
      },
      {
        "sid": "itr4",
        "lbl": "🏪 व्यवसाय / शेती / प्रोफेशन (ITR-4)",
        "rate": 699,
        "mode": "no_pdf",
        "feeNote": "व्यवसाय, दुकानदार व प्रोफेशनल व्यक्तींसाठी ITR-4 ई-फायलिंग",
        "docs": [
          "PAN कार्ड व आधार कार्ड (लिंक मोबाईलसह)",
          "व्यवसाय / मुख्य बँक खात्याचे वार्षिक स्टेटमेंट",
          "व्यवसाय उलाढाल / शेती उत्पन्न तपशील व कर्ज व्याज पुरावे (असल्यास)"
        ],
        "docSlots": [
          { "k": "PAN", "l": "💳 अर्जदाराचे PAN कार्ड *" },
          { "k": "आधार", "l": "🪪 अर्जदाराचे आधार कार्ड *" },
          { "k": "बँक_स्टेटमेंट", "l": "🏦 बँक स्टेटमेंट (१ एप्रिल - ३१ मार्च) PDF *" },
          { "k": "व्यवसाय_इतर", "l": "📊 व्यवसाय उत्पन्न / खर्च / इतर पुरावे (ऐच्छिक)" }
        ]
      },
      {
        "sid": "ca_bs",
        "lbl": "📑 बॅलन्स शीट व फायनल अकौंटसह ITR",
        "rate": 1499,
        "mode": "no_pdf",
        "feeNote": "बँक कर्ज / टेंडरसाठी कॅपिटल व बॅलन्स शीटसह ITR फायलिंग",
        "docs": [
          "PAN कार्ड व आधार कार्ड",
          "वार्षिक बँक स्टेटमेंट (सर्व बिझनेस व वैयक्तिक खाती)",
          "विक्री-खरेदी हिशोब, खर्च, स्टॉक व कर्ज/मालमत्ता तपशील"
        ],
        "docSlots": [
          { "k": "PAN", "l": "💳 अर्जदाराचे PAN कार्ड *" },
          { "k": "आधार", "l": "🪪 अर्जदाराचे आधार कार्ड *" },
          { "k": "बँक_स्टेटमेंट", "l": "🏦 वार्षिक बँक स्टेटमेंट PDF *" },
          { "k": "बॅलन्सशीट_तपशील", "l": "📑 विक्री-खरेदी हिशोब, खर्च व कर्ज तपशील *" }
        ]
      }
    ],
    "rate": 599
  },
  {
    "id": "combo_farmer",
    "cat": "combo",
    "ic": "🌾",
    "lbl": "शेतकरी कॉम्बो पॅक",
    "defMode": "no_pdf",
    "feeNote": "Farmer ID + डिजिटल ७/१२ + PM-KISAN स्टेटस एकत्रित पॅक",
    "docs": [
      "आधार कार्ड + OTP मोबाईल",
      "जमीन ७/१२ गट क्र. / गाव नाव",
      "पासपोर्ट फोटो"
    ],
    "docSlots": [
      { "k": "आधार", "l": "🪪 आधार कार्ड *" },
      { "k": "७१२", "l": "📜 जमीन ७/१२ फोटो *" },
      { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" }
    ],
    "rate": 99
  },
  {
    "id": "combo_student",
    "cat": "combo",
    "ic": "🎓",
    "lbl": "विद्यार्थी दाखले पॅक",
    "defMode": "no_pdf",
    "feeNote": "उत्पन्न + रहिवासी + जातीचा दाखला अर्ज एकत्रित पॅक",
    "docs": [
      "आधार कार्ड व शाळा बोनाफाईड / LC",
      "रेशन कार्ड / लाईट बिल",
      "पासपोर्ट फोटो व सही"
    ],
    "docSlots": [
      { "k": "आधार", "l": "🪪 आधार कार्ड *" },
      { "k": "रेशन", "l": "📄 रेशन कार्ड / LC *" },
      { "k": "फोटो", "l": "📷 पासपोर्ट फोटो *" }
    ],
    "rate": 199
  },
  {
    "id": "combo_family",
    "cat": "combo",
    "ic": "👨\u200d👩\u200d👧",
    "lbl": "कुटुंब स्मार्ट कार्ड पॅक",
    "defMode": "pdf",
    "feeNote": "एका कुटुंबाचे आधार + PAN + Voter / रेशन (४ PVC स्मार्ट कार्ड एकत्रित प्रिंट)",
    "docs": [
      "कार्ड PDF किंवा स्पष्ट फोटो"
    ],
    "rate": 150
  }
];

const DB = {
  meta: {
    shop: SHOP_NAME,
    upi: SHOP_UPI,
    phone: SHOP_PHONE,
    address: SHOP_ADDR,
    mapUrl: SHOP_MAP_URL,
    banner: SHOP_BANNER
  },
  rates: {},
  customCards: [],
  customSubOpts: {},
  hiddenIds: [],
  serviceOverrides: {},
  orders: [],
  feedbacks: [],
  agents: [],
  refCredits: {},
  loyaltyPoints: {},
  upiReceipts: [],
  vault: {},
  trackPins: {},
  couponUsage: {},
  agentPayouts: [],
  leads: [],
  archivedOrders: [],
  jobs: [],
  idempotencyKeys: {},
  rzpCheckouts: {},
  webhookEvents: {},
  authSecret: "",
  refreshSessions: {},
  encryptionKeyRing: null,
  uploadQuarantine: {},
  passkeys: [],
  passkeyRecoveryCodes: {}
};
const ORDERS = DB.orders;
const FEEDBACKS = DB.feedbacks;

function loadDb() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8") || "{}");
      if (parsed.meta && typeof parsed.meta === "object") Object.assign(DB.meta, parsed.meta);
      if (parsed.rates && typeof parsed.rates === "object") Object.assign(DB.rates, parsed.rates);
      if (Array.isArray(parsed.customCards)) DB.customCards = parsed.customCards;
      if (parsed.customSubOpts && typeof parsed.customSubOpts === "object") DB.customSubOpts = parsed.customSubOpts;
      if (Array.isArray(parsed.hiddenIds)) DB.hiddenIds = parsed.hiddenIds.map(String);
      if (parsed.serviceOverrides && typeof parsed.serviceOverrides === "object") {
        DB.serviceOverrides = parsed.serviceOverrides;
        stripStaleLegacyOverrides(DB.serviceOverrides);
      }
      if (Array.isArray(parsed.agents)) DB.agents = parsed.agents;
      if (parsed.refCredits && typeof parsed.refCredits === "object") DB.refCredits = parsed.refCredits;
      if (parsed.loyaltyPoints && typeof parsed.loyaltyPoints === "object") DB.loyaltyPoints = parsed.loyaltyPoints;
      if (Array.isArray(parsed.upiReceipts)) DB.upiReceipts = parsed.upiReceipts.slice(0, 80);
      if (parsed.vault && typeof parsed.vault === "object") DB.vault = parsed.vault;
      if (parsed.trackPins && typeof parsed.trackPins === "object") DB.trackPins = parsed.trackPins;
      if (parsed.couponUsage && typeof parsed.couponUsage === "object") DB.couponUsage = parsed.couponUsage;
      if (Array.isArray(parsed.agentPayouts)) DB.agentPayouts = parsed.agentPayouts;
      if (Array.isArray(parsed.leads)) DB.leads = parsed.leads;
      if (Array.isArray(parsed.archivedOrders)) DB.archivedOrders = parsed.archivedOrders.slice(0, 200);
      if (Array.isArray(parsed.jobs)) {
        DB.jobs = parsed.jobs.slice(0, 40).map((jb) => jb && jb.status === "running" ? { ...jb, status: "interrupted", updatedAt: Date.now() } : jb);
      }
      if (parsed.idempotencyKeys && typeof parsed.idempotencyKeys === "object") DB.idempotencyKeys = parsed.idempotencyKeys;
      if (parsed.rzpCheckouts && typeof parsed.rzpCheckouts === "object") DB.rzpCheckouts = parsed.rzpCheckouts;
      if (parsed.webhookEvents && typeof parsed.webhookEvents === "object") DB.webhookEvents = parsed.webhookEvents;
      if (typeof parsed.authSecret === "string" && parsed.authSecret) DB.authSecret = parsed.authSecret;
      if (parsed.refreshSessions && typeof parsed.refreshSessions === "object") DB.refreshSessions = parsed.refreshSessions;
      if (parsed.encryptionKeyRing && typeof parsed.encryptionKeyRing === "object") DB.encryptionKeyRing = parsed.encryptionKeyRing;
      if (parsed.uploadQuarantine && typeof parsed.uploadQuarantine === "object") DB.uploadQuarantine = parsed.uploadQuarantine;
      if (Array.isArray(parsed.passkeys)) DB.passkeys = parsed.passkeys;
      if (parsed.passkeyRecoveryCodes && typeof parsed.passkeyRecoveryCodes === "object") DB.passkeyRecoveryCodes = parsed.passkeyRecoveryCodes;
      if (Array.isArray(parsed.orders)) {
        DB.orders.length = 0;
        DB.orders.push(...parsed.orders.slice(0, 200));
      }
      if (Array.isArray(parsed.feedbacks)) {
        DB.feedbacks.length = 0;
        DB.feedbacks.push(...parsed.feedbacks.slice(0, 100));
      }
    }
    if (!Object.keys(DB.rates).length && process.env.PORTAL_RATES_JSON) {
      const envRates = JSON.parse(process.env.PORTAL_RATES_JSON);
      if (envRates && typeof envRates === "object") {
        Object.assign(DB.rates, envRates);
        if (!DB.meta.ratesUpdatedAt) DB.meta.ratesUpdatedAt = Date.now();
      }
    }
  } catch (e) {
    logStructured("warn", "db.load_failed", { error: e?.message || "load_error" });
  }
}

const cleanEnvUrl = (v) => {
  const raw = String(v || "");
  const m = raw.match(/https?:\/\/[A-Za-z0-9._-]+(?::\d+)?(?:\/[^\s'",;]*)?/i);
  if (m) return m[0].replace(/\/+$/, "");
  return raw.replace(/^[\s'"]+|[,\s'"]+$/g, "").replace(/^(?:UPSTASH_REDIS_REST_URL|FIREBASE_DB_URL)=/i, "").replace(/[\s\u0000-\u001F\u007F'"]+/g, "").replace(/\/+$/, "");
};
const cleanEnvToken = (v) => {
  const raw = String(v || "");
  const kv = raw.match(/(?:UPSTASH_REDIS_REST_TOKEN|FIREBASE_DB_SECRET)\s*=\s*["']?([^\s"'\r\n]+)["']?/i);
  const picked = kv ? kv[1] : raw;
  return picked.replace(/^(?:UPSTASH_REDIS_REST_TOKEN|FIREBASE_DB_SECRET)=/i, "").replace(/^Bearer\s+/i, "").replace(/[\s\u0000-\u001F\u007F-\uFFFF'"]+/g, "");
};
const UPSTASH_URL = cleanEnvUrl(process.env.UPSTASH_REDIS_REST_URL);
const UPSTASH_TOKEN = cleanEnvToken(process.env.UPSTASH_REDIS_REST_TOKEN);
const FIREBASE_URL = cleanEnvUrl(process.env.FIREBASE_DB_URL);
const FIREBASE_SECRET = cleanEnvToken(process.env.FIREBASE_DB_SECRET);

function getCloudDbKind() {
  if (UPSTASH_URL && UPSTASH_TOKEN) return "upstash";
  if (FIREBASE_URL) return "firebase";
  return "local";
}

function cloudJsonReq(urlStr, method, headers = {}, bodyStr = null, timeoutMs = 7000) {
  return new Promise((resolve) => {
    try {
      const sig = getRequestAbortSignal();
      if (sig?.aborted) {
        return resolve({ ok: false, status: 0, text: "", aborted: true, err: "request_aborted" });
      }
      const effTimeout = getRemainingDeadlineMs(timeoutMs);
      if (effTimeout <= 0) {
        return resolve({ ok: false, status: 0, text: "", isTimeout: true, err: "deadline_exceeded" });
      }
      const u = new URL(urlStr);
      const lib = u.protocol === "http:" ? http : https;
      const buf = bodyStr != null ? Buffer.from(bodyStr, "utf8") : null;
      let done = false;
      const finish = (resObj) => {
        if (done) return;
        done = true;
        if (sig) sig.removeEventListener("abort", onSignalAbort);
        resolve(resObj);
      };
      const req = lib.request({
        hostname: u.hostname,
        port: u.port || (u.protocol === "http:" ? 80 : 443),
        path: u.pathname + u.search,
        method,
        headers: { ...headers, ...(buf ? { "Content-Length": buf.length } : {}) },
        timeout: effTimeout
      }, (r) => {
        const ch = [];
        r.on("data", (d) => ch.push(d));
        r.on("end", () => {
          try { finish({ ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, text: Buffer.concat(ch).toString("utf8") }); }
          catch { finish({ ok: false, status: r.statusCode, text: "", err: "read_err" }); }
        });
      });
      const onSignalAbort = () => {
        try { req.destroy(new Error("Request aborted")); } catch {}
        finish({ ok: false, status: 0, text: "", aborted: true, err: "request_aborted" });
      };
      if (sig) sig.addEventListener("abort", onSignalAbort, { once: true });
      req.on("error", (e) => finish({ ok: false, status: 0, text: "", err: String(e?.code || e?.message || "net_err").slice(0, 40) }));
      req.on("timeout", () => { try { req.destroy(); } catch {} finish({ ok: false, status: 0, text: "", isTimeout: true, err: "timeout" }); });
      if (buf) req.write(buf);
      req.end();
    } catch (e) {
      resolve({ ok: false, status: 0, text: "", err: String(e?.code || e?.message || "url_err").slice(0, 40) });
    }
  });
}

async function cloudDbGetDetailed(key) {
  const kind = getCloudDbKind();
  return withTraceSpan("db.cloud.get", "CLIENT", { "db.system": kind, "db.operation": "get" }, async () => {
    if (kind === "upstash") {
      const r = await cloudJsonReq(`${UPSTASH_URL}/get/${encodeURIComponent(key)}`, "GET", { Authorization: `Bearer ${UPSTASH_TOKEN}`, ...getTraceHeaders() });
      if (!r.ok) return { ok: false, val: null, st: r.status, err: r.err || String(r.text || "").slice(0, 60) };
      try {
        const j = JSON.parse(r.text || "{}");
        if (typeof j.result === "string") return { ok: true, val: JSON.parse(j.result), st: r.status };
        return { ok: true, val: j.result || null, st: r.status };
      } catch (e) { return { ok: false, val: null, st: r.status, err: "parse:" + e.message }; }
    }
    if (kind === "firebase") {
      const q = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : "";
      const r = await cloudJsonReq(`${FIREBASE_URL}/${encodeURIComponent(key)}.json${q}`, "GET", getTraceHeaders());
      if (!r.ok) return { ok: false, val: null, st: r.status, err: String(r.text || "").slice(0, 80) };
      try { return { ok: true, val: JSON.parse(r.text || "null"), st: r.status }; } catch (e) { return { ok: false, val: null, st: r.status, err: "parse:" + e.message }; }
    }
    return { ok: true, val: null, st: 200 };
  });
}

async function cloudDbGet(key) {
  const r = await cloudDbGetDetailed(key);
  return r.ok ? r.val : null;
}

async function cloudDbSet(key, valObj) {
  const kind = getCloudDbKind();
  return withTraceSpan("db.cloud.set", "CLIENT", { "db.system": kind, "db.operation": "set" }, async () => {
    const str = JSON.stringify(valObj);
    if (kind === "upstash") {
      return cloudJsonReq(`${UPSTASH_URL}/set/${encodeURIComponent(key)}`, "POST", {
        Authorization: `Bearer ${UPSTASH_TOKEN}`,
        "Content-Type": "text/plain; charset=utf-8",
        ...getTraceHeaders()
      }, str, 7000);
    }
    if (kind === "firebase") {
      const q = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : "";
      return cloudJsonReq(`${FIREBASE_URL}/${encodeURIComponent(key)}.json${q}`, "PUT", {
        "Content-Type": "application/json; charset=utf-8",
        ...getTraceHeaders()
      }, str, 7000);
    }
    return { ok: true };
  });
}

const REDIS_CACHE_KEYS = Object.freeze({
  config: "cache:public:config:v1",
  display: "cache:public:display:v1"
});
const REDIS_CACHE_TTLS = Object.freeze({
  config: Math.max(5, Math.min(300, Number(process.env.REDIS_CONFIG_TTL_SEC) || 60)),
  display: Math.max(5, Math.min(120, Number(process.env.REDIS_DISPLAY_TTL_SEC) || 15))
});
let redisCacheEpoch = 1;
let primaryWriteSeq = 1;
const RYW_COOKIE_NAME = "parth_ryw";
const RYW_WINDOW_MS = Math.max(3000, Math.min(60000, Number(process.env.RYW_WINDOW_MS) || 15000));

function signReadYourWritesToken(seq, untilMs) {
  const payload = `${Math.max(1, Math.floor(Number(seq) || 1))}.${Math.floor(Number(untilMs) || 0)}`;
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(`ryw:${payload}`).digest("base64url").slice(0, 24);
  return `${payload}.${sig}`;
}
function verifyReadYourWritesToken(raw) {
  const parts = String(raw || "").trim().split(".");
  if (parts.length !== 3) return { ok: false, seq: 0, until: 0 };
  const seq = Number(parts[0]);
  const until = Number(parts[1]);
  const sig = parts[2];
  if (!Number.isFinite(seq) || !Number.isFinite(until) || seq < 1 || !sig) return { ok: false, seq: 0, until: 0 };
  const payload = `${Math.floor(seq)}.${Math.floor(until)}`;
  const expSig = crypto.createHmac("sha256", getAuthSecret()).update(`ryw:${payload}`).digest("base64url").slice(0, 24);
  if (!safeEqualStr(sig, expSig)) return { ok: false, seq: 0, until: 0 };
  if (Date.now() > until) return { ok: false, expired: true, seq: Math.floor(seq), until: Math.floor(until) };
  return { ok: true, seq: Math.floor(seq), until: Math.floor(until) };
}
function getReadYourWritesState(req) {
  const hdrTok = String(req?.headers?.["x-ryw-token"] || "").trim();
  const cookies = parseCookies(req || {});
  const raw = hdrTok || cookies[RYW_COOKIE_NAME] || "";
  if (!raw) return { ok: false, seq: 0, until: 0 };
  return verifyReadYourWritesToken(raw);
}
function markReadYourWrites(res, seq = primaryWriteSeq) {
  const targetRes = res || TRACE_ALS.getStore()?.res;
  if (!targetRes || targetRes.headersSent || targetRes.writableEnded) return "";
  const until = Date.now() + RYW_WINDOW_MS;
  const tok = signReadYourWritesToken(seq, until);
  targetRes._rywCookieVal = tok;
  targetRes._rywSeq = seq;
  return tok;
}
function buildReadYourWritesCookie(req, val) {
  const isHttps = String(req?.headers?.["x-forwarded-proto"] || "").toLowerCase() === "https" || !!req?.socket?.encrypted;
  const maxAge = Math.max(1, Math.ceil(RYW_WINDOW_MS / 1000));
  const parts = [`${RYW_COOKIE_NAME}=${encodeURIComponent(val || "")}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

async function redisCacheGet(key) {
  if (getCloudDbKind() !== "upstash" || !key) return null;
  return withTraceSpan("cache.redis.get", "CLIENT", { "db.system": "redis", "cache.key": key }, async () => {
    const r = await cloudJsonReq(`${UPSTASH_URL}/get/${encodeURIComponent(key)}`, "GET", {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      ...getTraceHeaders()
    }, null, 1200);
    if (!r.ok) return null;
    try {
      const j = JSON.parse(r.text || "{}");
      if (j.result == null) return null;
      return typeof j.result === "string" ? JSON.parse(j.result) : j.result;
    } catch {
      return null;
    }
  });
}

async function redisCacheSetEx(key, ttlSec, valObj) {
  if (getCloudDbKind() !== "upstash" || !key) return false;
  const ttl = Math.max(1, Math.floor(Number(ttlSec) || 30));
  return withTraceSpan("cache.redis.setex", "CLIENT", { "db.system": "redis", "cache.key": key, "cache.ttl_sec": ttl }, async () => {
    const r = await cloudJsonReq(`${UPSTASH_URL}/setex/${encodeURIComponent(key)}/${ttl}`, "POST", {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      "Content-Type": "text/plain; charset=utf-8",
      ...getTraceHeaders()
    }, JSON.stringify(valObj), 1200);
    return !!r.ok;
  });
}

async function redisCacheDel(keys = []) {
  const list = (Array.isArray(keys) ? keys : [keys]).map((k) => String(k || "").trim()).filter(Boolean);
  if (getCloudDbKind() !== "upstash" || !list.length) return true;
  return withTraceSpan("cache.redis.del", "CLIENT", { "db.system": "redis", "cache.keys_count": list.length }, async () => {
    const pathPart = list.map((k) => encodeURIComponent(k)).join("/");
    const r = await cloudJsonReq(`${UPSTASH_URL}/del/${pathPart}`, "POST", {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      ...getTraceHeaders()
    }, null, 1500);
    return !!r.ok;
  });
}

async function invalidatePublicReadCache() {
  redisCacheEpoch++;
  return redisCacheDel([REDIS_CACHE_KEYS.config, REDIS_CACHE_KEYS.display]).catch(() => false);
}

let cloudHydratedOk = getCloudDbKind() === "local";
let ratesHydratedOk = getCloudDbKind() === "local";
let cloudHydrateRetryAt = 0;
let lastCloudDiag = {};
function sanitizeDiagStr(v) {
  return String(v || "")
    .replace(/https?:\/\/[^@\s]+@/gi, "https://[redacted]@")
    .replace(/([?&](?:token|key|secret|pin|auth|password|sig|q|mobile|phone|aadhaar)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[redacted]")
    .replace(/\b\d{10,12}\b/g, "[redacted-num]")
    .slice(0, 140);
}
const SENSITIVE_LOG_KEY_RE = /pass|pin|pwd|secret|token|auth|signature|cookie|mobile|phone|aadhaar|bank|dataurl|attachment|address|email|name|files|utr|otp|cust/i;
let customLogSink = null;
function setLogSink(fn) {
  customLogSink = typeof fn === "function" ? fn : null;
}
function sanitizeLogVal(v, keyHint = "") {
  if (v == null) return undefined;
  if (keyHint && SENSITIVE_LOG_KEY_RE.test(keyHint)) return "[redacted]";
  if (typeof v === "string") return sanitizeDiagStr(v);
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.slice(0, 10).map((x) => sanitizeLogVal(x, keyHint));
  if (typeof v === "object") {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      if (val !== undefined) out[k] = sanitizeLogVal(val, k);
    }
    return out;
  }
  return undefined;
}
const TRACE_ALS = new AsyncLocalStorage();
const RECENT_TRACES = [];
function getDefaultRequestDeadlineMs() {
  return Math.max(100, Number(process.env.REQUEST_DEADLINE_MS) || 10000);
}
function getRequestDeadlineContext() {
  const s = TRACE_ALS.getStore();
  return s ? { deadlineAt: s.deadlineAt || 0, abortCtrl: s.abortCtrl || null } : { deadlineAt: 0, abortCtrl: null };
}
function getRequestAbortSignal() {
  return TRACE_ALS.getStore()?.abortCtrl?.signal || null;
}
function isRequestAborted() {
  return !!TRACE_ALS.getStore()?.abortCtrl?.signal?.aborted;
}
function getRemainingDeadlineMs(capMs = 10000) {
  const s = TRACE_ALS.getStore();
  const cap = Math.max(1, Number(capMs) || 10000);
  if (!s || !s.deadlineAt) return cap;
  return Math.max(0, Math.min(cap, s.deadlineAt - Date.now()));
}
function parseTraceparent(raw) {
  const m = String(raw || "").trim().match(/^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i);
  if (!m || /^0+$/.test(m[1]) || /^0+$/.test(m[2])) return null;
  return { traceId: m[1].toLowerCase(), parentSpanId: m[2].toLowerCase() };
}
function getTraceHeaders() {
  const cur = TRACE_ALS.getStore();
  if (!cur?.traceId || !cur?.spanId) return {};
  return { traceparent: `00-${cur.traceId}-${cur.spanId}-01` };
}
function exportOtlpTrace(traceId, spans) {
  const endpoint = String(process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "").trim();
  if (!endpoint || !Array.isArray(spans) || !spans.length) return;
  const url = endpoint.endsWith("/v1/traces") ? endpoint : `${endpoint.replace(/\/+$/, "")}/v1/traces`;
  const kindNum = { INTERNAL: 1, SERVER: 2, CLIENT: 3 };
  const payload = {
    resourceSpans: [{
      resource: { attributes: [{ key: "service.name", value: { stringValue: "parth-online-seva-portal" } }] },
      scopeSpans: [{
        scope: { name: "parth.tracer", version: "1.0.0" },
        spans: spans.map((sp) => ({
          traceId: sp.traceId,
          spanId: sp.spanId,
          ...(sp.parentSpanId ? { parentSpanId: sp.parentSpanId } : {}),
          name: sp.name,
          kind: kindNum[sp.kind] || 1,
          startTimeUnixNano: String(sp.startUnixNano),
          endTimeUnixNano: String(sp.endUnixNano),
          attributes: Object.entries(sp.attributes || {}).map(([k, v]) => ({
            key: k,
            value: typeof v === "number" ? { doubleValue: v } : { stringValue: String(v) }
          })),
          status: { code: sp.ok ? 1 : 2 }
        }))
      }]
    }]
  };
  const hdrs = { "Content-Type": "application/json" };
  const auth = String(process.env.OTEL_EXPORTER_OTLP_HEADERS || "").trim();
  if (auth && auth.includes("=")) {
    const eq = auth.indexOf("=");
    hdrs[auth.slice(0, eq).trim()] = auth.slice(eq + 1).trim();
  }
  postRawBuffer(url, Buffer.from(JSON.stringify(payload), "utf8"), hdrs, 3000).catch(() => {});
}
async function withTraceSpan(name, kind, attrs, fn, incomingTraceparent = "", rootDeadlineCtx = null) {
  const parentCtx = TRACE_ALS.getStore();
  const parsed = !parentCtx && incomingTraceparent ? parseTraceparent(incomingTraceparent) : null;
  const traceId = parentCtx?.traceId || parsed?.traceId || crypto.randomBytes(16).toString("hex");
  const spanId = crypto.randomBytes(8).toString("hex");
  const parentSpanId = parentCtx?.spanId || parsed?.parentSpanId || "";
  const rootBucket = parentCtx?.spans || [];
  const startUnixNano = BigInt(Date.now()) * 1000000n;
  const startHr = process.hrtime.bigint();
  const spanRec = {
    traceId,
    spanId,
    ...(parentSpanId ? { parentSpanId } : {}),
    name: String(name || "span"),
    kind: String(kind || "INTERNAL"),
    startUnixNano,
    endUnixNano: startUnixNano,
    durationMs: 0,
    attributes: sanitizeLogVal(attrs) || {},
    ok: true
  };
  rootBucket.push(spanRec);
  const ctx = {
    traceId,
    spanId,
    spans: rootBucket,
    rootSpan: spanRec,
    deadlineAt: parentCtx?.deadlineAt || rootDeadlineCtx?.deadlineAt || 0,
    abortCtrl: parentCtx?.abortCtrl || rootDeadlineCtx?.abortCtrl || null,
    res: parentCtx?.res || rootDeadlineCtx?.res || null
  };
  try {
    return await TRACE_ALS.run(ctx, () => fn(spanRec));
  } catch (e) {
    spanRec.ok = false;
    spanRec.attributes.error = sanitizeDiagStr(e?.message || "error");
    throw e;
  } finally {
    const elapsedNs = process.hrtime.bigint() - startHr;
    spanRec.endUnixNano = startUnixNano + elapsedNs;
    spanRec.durationMs = Number((Number(elapsedNs) / 1e6).toFixed(2));
    if (!parentCtx) {
      RECENT_TRACES.unshift({
        traceId,
        root: spanRec.name,
        durationMs: spanRec.durationMs,
        ok: spanRec.ok,
        ts: Date.now(),
        spans: rootBucket.map((s) => ({
          spanId: s.spanId,
          parentSpanId: s.parentSpanId || "",
          name: s.name,
          kind: s.kind,
          durationMs: s.durationMs,
          ok: s.ok,
          attributes: s.attributes
        }))
      });
      if (RECENT_TRACES.length > 50) RECENT_TRACES.length = 50;
      exportOtlpTrace(traceId, rootBucket);
    }
  }
}

function logStructured(level, event, fields = {}, req = null) {
  const activeTrace = TRACE_ALS.getStore();
  const rec = {
    ts: new Date().toISOString(),
    level: String(level || "info"),
    event: String(event || "app.event"),
    ...(req?._cid ? { requestId: req._cid } : {}),
    ...(activeTrace?.traceId ? { traceId: activeTrace.traceId } : {}),
    ...sanitizeLogVal(fields)
  };
  const line = JSON.stringify(rec);
  if (customLogSink) {
    try { customLogSink(rec, line); } catch {}
    return rec;
  }
  if (process.env.NODE_ENV === "test" && process.env.ENABLE_TEST_LOGS !== "1") return rec;
  const stream = (level === "error" || level === "warn") ? process.stderr : process.stdout;
  stream.write(line + "\n");
  return rec;
}

const ROUTE_LATENCY_MAP = new Map();
const ACTIVE_P95_ALERTS = [];
const SLO_POLICY = Object.freeze({
  windowDays: 30,
  windowMs: 30 * 86400000,
  targetAvailabilityPct: 99.9,
  allowedFailureRatio: 0.001,
  allowedDowntimeMinutes30d: 43.2,
  targetP95Ms: Math.max(50, Number(process.env.P95_ALERT_THRESHOLD_MS) || 800),
  onBudgetExhausted: ["freeze_non_critical_deploys", "pause_non_essential_bulk_jobs", "prioritize_reliability_fixes_only"]
});
const SLO_EVENTS = [];
function getMinSloErrorFloor() {
  return Math.max(1, Number(process.env.SLO_MIN_ERROR_FLOOR) || 20);
}
function recordSloOutcome(statusCode, durationMs = 0, routePath = "/", nowMs = Date.now()) {
  if (String(routePath || "").startsWith("/api/admin/slo")) return;
  const st = Number(statusCode || 200);
  const failed = st >= 500;
  SLO_EVENTS.push({ ts: nowMs, failed, ms: Number(durationMs) || 0 });
  const cutoff = nowMs - SLO_POLICY.windowMs;
  while (SLO_EVENTS.length > 0 && SLO_EVENTS[0].ts < cutoff) SLO_EVENTS.shift();
  if (SLO_EVENTS.length > 50000) SLO_EVENTS.splice(0, SLO_EVENTS.length - 50000);
}
function getSloStatus(nowMs = Date.now()) {
  const cutoff = nowMs - SLO_POLICY.windowMs;
  const recent = SLO_EVENTS.filter((e) => e.ts >= cutoff);
  const totalRequests = recent.length;
  const failedRequests = recent.reduce((n, e) => n + (e.failed ? 1 : 0), 0);
  const availabilityPct = totalRequests > 0
    ? Number((((totalRequests - failedRequests) / totalRequests) * 100).toFixed(4))
    : 100;
  const minFloor = getMinSloErrorFloor();
  const allowedErrors = Math.max(minFloor, Math.floor(totalRequests * SLO_POLICY.allowedFailureRatio));
  const remainingErrorBudget = Math.max(0, allowedErrors - failedRequests);
  const budgetRemainingPct = allowedErrors > 0 ? Number(((remainingErrorBudget / allowedErrors) * 100).toFixed(2)) : 0;
  const budgetExhausted = failedRequests >= allowedErrors;
  return {
    ok: true,
    policy: SLO_POLICY,
    windowRequests: totalRequests,
    failedRequests,
    availabilityPct,
    allowedErrorBudget: allowedErrors,
    remainingErrorBudget,
    budgetRemainingPct,
    budgetExhausted,
    deployFreeze: budgetExhausted,
    pauseNonEssentialJobs: budgetExhausted,
    stoppedActions: budgetExhausted ? SLO_POLICY.onBudgetExhausted : []
  };
}
function resetSloWindow() {
  SLO_EVENTS.length = 0;
}
function calcPercentile(sortedNums, p) {
  if (!sortedNums.length) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.ceil((p / 100) * sortedNums.length) - 1));
  return Number(sortedNums[idx].toFixed(2));
}
function recordRouteLatency(routeKey, durationMs, nowMs = Date.now()) {
  const windowMs = Math.max(5000, Number(process.env.P95_WINDOW_MS) || 5 * 60 * 1000);
  const thresholdMs = Math.max(50, Number(process.env.P95_ALERT_THRESHOLD_MS) || 800);
  const sustainMs = Math.max(100, Number(process.env.P95_SUSTAIN_MS) || 5 * 60 * 1000);
  const minSamples = Math.max(1, Number(process.env.P95_MIN_SAMPLES) || 3);
  if (ROUTE_LATENCY_MAP.size > 200 && !ROUTE_LATENCY_MAP.has(routeKey)) {
    const firstKey = ROUTE_LATENCY_MAP.keys().next().value;
    if (firstKey) ROUTE_LATENCY_MAP.delete(firstKey);
  }
  let entry = ROUTE_LATENCY_MAP.get(routeKey);
  if (!entry) {
    entry = { samples: [], highSinceTs: 0, lastAlertTs: 0 };
    ROUTE_LATENCY_MAP.set(routeKey, entry);
  }
  entry.samples.push({ ts: nowMs, ms: Number(durationMs) || 0 });
  const cutoff = nowMs - windowMs;
  while (entry.samples.length && (entry.samples[0].ts < cutoff || entry.samples.length > 500)) {
    entry.samples.shift();
  }
  const sorted = entry.samples.map((x) => x.ms).sort((a, b) => a - b);
  const p95Ms = calcPercentile(sorted, 95);
  let alerted = false;
  if (sorted.length >= minSamples && p95Ms > thresholdMs) {
    if (!entry.highSinceTs) entry.highSinceTs = nowMs;
    const highForMs = nowMs - entry.highSinceTs;
    if (highForMs >= sustainMs && (!entry.lastAlertTs || (nowMs - entry.lastAlertTs) >= 15 * 60 * 1000)) {
      entry.lastAlertTs = nowMs;
      alerted = true;
      const alertObj = { ts: nowMs, route: routeKey, p95Ms, thresholdMs, sustainedMs: highForMs };
      ACTIVE_P95_ALERTS.unshift(alertObj);
      if (ACTIVE_P95_ALERTS.length > 50) ACTIVE_P95_ALERTS.length = 50;
      logStructured("warn", "perf.p95_sustained_high", alertObj);
      if (typeof notifyOwnerText === "function" && process.env.P95_NOTIFY_OWNER !== "0") {
        notifyOwnerText("High Latency Alert", `⚠️ Route ${routeKey} p95 latency ${p95Ms}ms (> ${thresholdMs}ms) stayed high for ${Math.round(highForMs / 1000)}s`).catch(() => {});
      }
    }
  } else if (p95Ms <= thresholdMs) {
    entry.highSinceTs = 0;
  }
  return { route: routeKey, p95Ms, count: sorted.length, highSinceTs: entry.highSinceTs, alerted };
}
function getRouteLatencySummary(nowMs = Date.now()) {
  const windowMs = Math.max(5000, Number(process.env.P95_WINDOW_MS) || 5 * 60 * 1000);
  const cutoff = nowMs - windowMs;
  const routes = [];
  for (const [route, entry] of ROUTE_LATENCY_MAP.entries()) {
    const active = entry.samples.filter((s) => s.ts >= cutoff).map((s) => s.ms).sort((a, b) => a - b);
    if (!active.length) continue;
    routes.push({
      route,
      count: active.length,
      p50Ms: calcPercentile(active, 50),
      p95Ms: calcPercentile(active, 95),
      maxMs: Number(active[active.length - 1].toFixed(2)),
      sustainedHighMs: entry.highSinceTs ? Math.max(0, nowMs - entry.highSinceTs) : 0
    });
  }
  routes.sort((a, b) => b.p95Ms - a.p95Ms);
  return { routes, activeAlerts: ACTIVE_P95_ALERTS.slice(0, 20), recentTraces: RECENT_TRACES.slice(0, 20) };
}

function stripStaleLegacyOverrides(ovMap) {
  if (!ovMap || typeof ovMap !== "object") return false;
  let dirty = false;
  const dom = ovMap.domicile;
  if (dom && typeof dom === "object") {
    const isOldSlots = Array.isArray(dom.docSlots) && dom.docSlots.length <= 5 &&
      dom.docSlots.some((s) => /^doc_\d+$/.test(String(s?.k || "")) || /१५ वर्षे रहिवासी पुरावा/.test(String(s?.l || "")));
    const isOldDocs = Array.isArray(dom.docs) && dom.docs.some((d) => /आधार कार्ड व रेशन कार्ड|१५ वर्षे रहिवासी पुरावा \(वीजबिल\/ग्रामपंचायत\)/.test(String(d || "")));
    if (isOldSlots) { delete dom.docSlots; dirty = true; }
    if (isOldDocs) { delete dom.docs; dirty = true; }
    if ((isOldSlots || isOldDocs) && String(dom.feeNote || "").trim() === "आपले सरकार पोर्टल अर्ज व स्कॅनिंग सेवा") {
      delete dom.feeNote; dirty = true;
    }
    if (!Object.keys(dom).length) delete ovMap.domicile;
  }
  const cas = ovMap.caste;
  if (cas && typeof cas === "object") {
    const isOldSlots = Array.isArray(cas.docSlots) && cas.docSlots.length <= 5 &&
      cas.docSlots.some((s) => /^doc_\d+$/.test(String(s?.k || "")) || /तलाठी वंशावळ व प्रतिज्ञापत्र/.test(String(s?.l || "")));
    const isOldDocs = Array.isArray(cas.docs) && cas.docs.some((d) => /अर्जदाराचे आधार व शाळा दाखला \(LC\)|तलाठी वंशावळ व प्रतिज्ञापत्र/.test(String(d || "")));
    if (isOldSlots) { delete cas.docSlots; dirty = true; }
    if (isOldDocs) { delete cas.docs; dirty = true; }
    if ((isOldSlots || isOldDocs) && String(cas.feeNote || "").trim() === "आपले सरकार पोर्टल वंशावळ व दस्तऐवज अपलोड सेवा") {
      delete cas.feeNote; dirty = true;
    }
    if (!Object.keys(cas).length) delete ovMap.caste;
  }
  const nclOv = ovMap.ncl;
  if (nclOv && typeof nclOv === "object") {
    if (String(nclOv.lbl || "").trim() === "नॉन-क्रिमिलेअर") { delete nclOv.lbl; dirty = true; }
    if (String(nclOv.feeNote || "").trim() === "आपले सरकार पोर्टल उत्पन्न पडताळणी व अर्ज सेवा") { delete nclOv.feeNote; dirty = true; }
    if (!Object.keys(nclOv).length) delete ovMap.ncl;
  }
  const ncOv = ovMap.non_criminal;
  if (ncOv && typeof ncOv === "object") {
    if (/^नॉन-क्रिमिनल\s*\/\s*चारित्र्य दाखला$/.test(String(ncOv.lbl || "").trim())) { delete ncOv.lbl; dirty = true; }
    if (String(ncOv.feeNote || "").trim() === "पोलीस चारित्र्य पडताळणी (Police Clearance / Non-Criminal Certificate) ऑनलाइन अर्ज") { delete ncOv.feeNote; dirty = true; }
    if (!Object.keys(ncOv).length) delete ovMap.non_criminal;
  }
  return dirty;
}
function applyRatesPayload(src) {
  if (!src || typeof src !== "object") return;
  const incomingRates = (src.rates && typeof src.rates === "object") ? src.rates : {};
  const incomingTs = Number(src.ratesUpdatedAt ?? src.meta?.ratesUpdatedAt ?? 0) || 0;
  const curTs = Number(DB.meta.ratesUpdatedAt) || 0;
  const hasCur = Object.keys(DB.rates).length > 0;
  const hasInc = Object.keys(incomingRates).length > 0;
  if (hasInc && (!hasCur || incomingTs >= curTs)) {
    Object.assign(DB.rates, incomingRates);
    if (incomingTs > curTs) DB.meta.ratesUpdatedAt = incomingTs;
  }
  if (Array.isArray(src.customCards) && (incomingTs >= curTs || (!DB.customCards.length && src.customCards.length))) {
    DB.customCards = src.customCards;
  }
  if (src.customSubOpts && typeof src.customSubOpts === "object" && (incomingTs >= curTs || (!Object.keys(DB.customSubOpts).length && Object.keys(src.customSubOpts).length))) {
    DB.customSubOpts = src.customSubOpts;
  }
  if (Array.isArray(src.hiddenIds) && (incomingTs >= curTs || (!DB.hiddenIds.length && src.hiddenIds.length))) {
    DB.hiddenIds = src.hiddenIds.map(String);
  }
  if (src.serviceOverrides && typeof src.serviceOverrides === "object" && (incomingTs >= curTs || (!Object.keys(DB.serviceOverrides).length && Object.keys(src.serviceOverrides).length))) {
    DB.serviceOverrides = src.serviceOverrides;
    stripStaleLegacyOverrides(DB.serviceOverrides);
  }
}

async function hydrateCloudDb(opts = {}) {
  if (getCloudDbKind() === "local") {
    cloudHydratedOk = true;
    return true;
  }
  const maxAttempts = Math.max(1, Math.min(3, Number(opts.maxAttempts) || 2));
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let failFast = false;
    try {
      const [rRes, mRes, oRes, vRes] = await Promise.all([
        cloudDbGetDetailed("parth_portal_rates_v1"),
        cloudDbGetDetailed("parth_portal_meta_v1"),
        cloudDbGetDetailed("parth_portal_orders_v1"),
        cloudDbGetDetailed("parth_portal_vault_v1")
      ]);
      lastCloudDiag = {
        rOk: rRes.ok, rSt: rRes.st || 0, rHas: !!(rRes.val && rRes.val.rates), rErr: sanitizeDiagStr(rRes.err || ""),
        mOk: mRes.ok, mSt: mRes.st || 0, mHas: !!(mRes.val && mRes.val.rates), mErr: sanitizeDiagStr(mRes.err || "")
      };
      if (/econnrefused|enotfound|enetunreach/i.test(String(rRes.err || mRes.err || ""))) failFast = true;
      const m = mRes.ok ? mRes.val : null;
      const rDoc = rRes.ok ? rRes.val : null;
      const o = oRes.ok ? oRes.val : null;
      const vDoc = vRes.ok ? vRes.val : null;
      if (m && typeof m === "object") {
        if (m.meta && typeof m.meta === "object") Object.assign(DB.meta, m.meta);
        applyRatesPayload(m);
        if (Array.isArray(m.agents)) DB.agents = m.agents;
        if (m.refCredits && typeof m.refCredits === "object") DB.refCredits = m.refCredits;
        if (m.loyaltyPoints && typeof m.loyaltyPoints === "object") DB.loyaltyPoints = m.loyaltyPoints;
        if (Array.isArray(m.upiReceipts)) DB.upiReceipts = m.upiReceipts.slice(0, 80);
        if (m.vault && typeof m.vault === "object") Object.assign(DB.vault, m.vault);
        if (m.trackPins && typeof m.trackPins === "object") DB.trackPins = m.trackPins;
        if (m.couponUsage && typeof m.couponUsage === "object") DB.couponUsage = m.couponUsage;
        if (Array.isArray(m.agentPayouts)) DB.agentPayouts = m.agentPayouts;
        if (Array.isArray(m.leads)) DB.leads = m.leads;
        if (Array.isArray(m.archivedOrders)) DB.archivedOrders = m.archivedOrders.slice(0, 200);
        if (Array.isArray(m.feedbacks)) {
          DB.feedbacks.length = 0;
          DB.feedbacks.push(...m.feedbacks.slice(0, 100));
        }
      }
      if (rDoc && typeof rDoc === "object") {
        applyRatesPayload(rDoc);
        ["printBwRate", "printColorRate", "printDuplexRate", "printLegalRate", "printA3Rate", "printBindingRate"].forEach((pk) => {
          if (rDoc[pk] != null && DB.meta[pk] == null) DB.meta[pk] = rDoc[pk];
        });
      }
      if (vDoc && typeof vDoc === "object") {
        Object.assign(DB.vault, vDoc);
      }
      if (Array.isArray(o) && o.length) {
        DB.orders.length = 0;
        DB.orders.push(...o.slice(0, 200));
      }
      if (rRes.ok && rDoc && rDoc.rates && Object.keys(rDoc.rates).length > 0) {
        ratesHydratedOk = true;
      }
      if (rRes.ok && mRes.ok) {
        cloudHydratedOk = true;
        ratesHydratedOk = true;
        try {
          fs.mkdirSync(DATA_DIR, { recursive: true });
          fs.writeFileSync(DB_FILE, JSON.stringify({ meta: DB.meta, rates: DB.rates, customCards: DB.customCards, customSubOpts: DB.customSubOpts, hiddenIds: DB.hiddenIds, serviceOverrides: DB.serviceOverrides, agents: DB.agents, refCredits: DB.refCredits, loyaltyPoints: DB.loyaltyPoints, upiReceipts: DB.upiReceipts.slice(0, 80), vault: DB.vault, trackPins: DB.trackPins, couponUsage: DB.couponUsage, agentPayouts: DB.agentPayouts.slice(0, 200), leads: DB.leads.slice(0, 100), orders: DB.orders.slice(0, 200), feedbacks: DB.feedbacks.slice(0, 100) }), "utf8");
        } catch {}
        return true;
      }
    } catch (e) {
      logStructured("warn", "db.hydrate_failed", { error: e?.message || "hydrate_error" });
    }
    if (failFast) break;
    logStructured("warn", "db.hydrate_incomplete", lastCloudDiag);
    if (attempt < maxAttempts - 1) await new Promise((res) => setTimeout(res, 250 * (attempt + 1)));
  }
  cloudHydrateRetryAt = Date.now();
  return false;
}

async function ensureCloudHydrated() {
  if (cloudHydratedOk || getCloudDbKind() === "local") return;
  const budgetMs = Math.min(2500, Math.max(300, getRemainingDeadlineMs(2500)));
  await Promise.race([
    cloudHydratePromise,
    new Promise((resolve) => setTimeout(resolve, budgetMs))
  ]);
  if (cloudHydratedOk || getCloudDbKind() === "local") return;
  const now = Date.now();
  if (now - cloudHydrateRetryAt < 10000) return;
  cloudHydrateRetryAt = now;
  // Refresh in background so degraded cloud/cache stores never block primary local fallback
  hydrateCloudDb({ maxAttempts: 1 }).catch(() => {});
}

function computeExpectedReadyStr(cardType, reqMode, isUrgent) {
  if (isUrgent) return "आज प्राधान्याने (Express ⚡)";
  const ct = String(cardType || "").toLowerCase();
  let days = reqMode === "pdf" ? 0 : 3;
  if (/satbara|aath_a|idautocut|a4combo|voterpvc|aadhaar|pan$/.test(ct)) days = 1;
  else if (/farmercard|pmkisan|newpan|eshram|abha|ayushman|npci|gst_return/.test(ct)) days = 2;
  else if (/income|domicile|caste|ncl|non_criminal|rationcard|gazette|shopact|^gst$|itr/.test(ct)) days = 5;
  const d = new Date();
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) added++;
  }
  const mons = ["जाने", "फेब्रु", "मार्च", "एप्रिल", "मे", "जून", "जुलै", "ऑग", "सप्टें", "ऑक्टो", "नोव्हें", "डिसें"];
  return days === 0 ? "आज (१५-३० मि.)" : `${d.getDate()} ${mons[d.getMonth()]} (अंदाजे)`;
}

function appendAudit(ord, by, action) {
  if (!ord) return;
  if (!Array.isArray(ord.auditLog)) ord.auditLog = [];
  ord.auditLog.push({ at: Date.now(), by: String(by || "System"), action: String(action || "") });
  if (ord.auditLog.length > 25) ord.auditLog = ord.auditLog.slice(-25);
}

function defaultComboSteps(cardType) {
  if (cardType === "combo_farmer") return [{ l: "डिजिटल ७/१२ व ८-अ", done: false }, { l: "AgriStack Farmer ID", done: false }, { l: "PM-KISAN स्टेटस/KYC", done: false }];
  if (cardType === "combo_student") return [{ l: "उत्पन्नाचा दाखला", done: false }, { l: "रहिवासी / डोमिसाईल", done: false }, { l: "जातीचा दाखला", done: false }];
  if (cardType === "combo_family") return [{ l: "कार्ड १ व २ तयार", done: false }, { l: "कार्ड ३ व ४ तयार", done: false }, { l: "A4/PVC फायनल प्रिंट", done: false }];
  return [];
}

function sanitizeDlFilename(ord, fallback, mime) {
  const nm = String(ord?.customerName || "Customer").replace(/[^A-Za-z0-9\s_-]/g, "").trim().replace(/\s+/g, "_").slice(0, 22) || "Customer";
  const ct = String(ord?.cardType || "Doc").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 14) || "Doc";
  const tok = String(ord?.token || "WEB").replace(/[^A-Za-z0-9_-]/g, "");
  const ext = String(mime || "").includes("image/") ? ".jpg" : ".pdf";
  if (fallback && /\.(jpg|jpeg|png|pdf)$/i.test(fallback) && !/^doc\d*|file|image/i.test(fallback)) {
    return `${nm}_${tok}_${fallback.replace(/[^\w.\-()]+/g, "_").slice(-24)}`;
  }
  return `${nm}_${ct}_${tok}${ext}`;
}

function getKeyRotationIntervalMs() {
  return Math.max(100, Number(process.env.KEY_ROTATION_MS) || (90 * 86400000));
}
function decodeKeyMaterial(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const buf = /^[0-9a-fA-F]{64}$/.test(s) ? Buffer.from(s, "hex") : Buffer.from(s, "base64");
  if (buf.length === 32) return buf;
  return crypto.createHash("sha256").update(s).digest();
}
function ensureEncryptionKeyRing(now = Date.now()) {
  if (!DB.encryptionKeyRing || typeof DB.encryptionKeyRing !== "object") {
    DB.encryptionKeyRing = { activeKid: "", keys: {}, updatedAt: now };
  }
  const ring = DB.encryptionKeyRing;
  if (!ring.keys || typeof ring.keys !== "object") ring.keys = {};
  const envKeysRaw = String(process.env.DATA_ENCRYPTION_KEYS || "").trim();
  if (envKeysRaw) {
    envKeysRaw.split(",").forEach((pair) => {
      const idx = pair.indexOf(":");
      if (idx <= 0) return;
      const kid = pair.slice(0, idx).trim();
      const mat = decodeKeyMaterial(pair.slice(idx + 1));
      if (kid && mat && !ring.keys[kid]) {
        ring.keys[kid] = { keyB64: mat.toString("base64"), createdAt: now, status: "retired", source: "env" };
      }
    });
    const envAct = String(process.env.DATA_ENCRYPTION_ACTIVE_KID || "").trim();
    if (envAct && ring.keys[envAct]) {
      Object.values(ring.keys).forEach((k) => { if (k && k.status === "active") k.status = "retired"; });
      ring.keys[envAct].status = "active";
      ring.activeKid = envAct;
    }
  }
  if (!ring.activeKid || !ring.keys[ring.activeKid]) {
    const firstId = Object.keys(ring.keys)[0];
    if (firstId) {
      ring.activeKid = firstId;
      ring.keys[firstId].status = "active";
    } else {
      const kid = "k1";
      ring.keys[kid] = { keyB64: crypto.randomBytes(32).toString("base64"), createdAt: now, status: "active" };
      ring.activeKid = kid;
      ring.updatedAt = now;
    }
  }
  const cur = ring.keys[ring.activeKid];
  const rotMs = getKeyRotationIntervalMs();
  if (cur && (now - Number(cur.createdAt || 0)) >= rotMs) {
    return rotateEncryptionKey(now, { reason: "scheduled_rotation" }).ring;
  }
  return ring;
}
function rotateEncryptionKey(now = Date.now(), meta = {}) {
  const ring = DB.encryptionKeyRing && typeof DB.encryptionKeyRing === "object"
    ? DB.encryptionKeyRing
    : ensureEncryptionKeyRing(now);
  if (ring.activeKid && ring.keys[ring.activeKid]) {
    ring.keys[ring.activeKid].status = "retired";
    ring.keys[ring.activeKid].retiredAt = now;
  }
  const nextNum = Object.keys(ring.keys || {}).length + 1;
  let nextKid = `k${nextNum}`;
  while (ring.keys[nextKid]) nextKid += "_" + crypto.randomBytes(2).toString("hex");
  ring.keys[nextKid] = {
    keyB64: crypto.randomBytes(32).toString("base64"),
    createdAt: now,
    status: "active",
    reason: String(meta.reason || "manual_rotation")
  };
  ring.activeKid = nextKid;
  ring.updatedAt = now;
  logStructured("info", "security.encryption_key_rotated", { activeKid: nextKid, reason: ring.keys[nextKid].reason });
  return { ring, activeKid: nextKid };
}
function getEncryptionKeyStatus(now = Date.now()) {
  const ring = ensureEncryptionKeyRing(now);
  const rotMs = getKeyRotationIntervalMs();
  const activeEntry = ring.keys[ring.activeKid];
  return {
    activeKid: ring.activeKid,
    rotationIntervalMs: rotMs,
    nextRotationAt: Number(activeEntry?.createdAt || 0) + rotMs,
    keys: Object.entries(ring.keys).map(([kid, k]) => ({
      kid,
      status: kid === ring.activeKid ? "active" : (k.status || "retired"),
      createdAt: k.createdAt || 0,
      retiredAt: k.retiredAt || null
    }))
  };
}
function encryptSensitiveValue(plaintext, opts = {}) {
  const raw = String(plaintext ?? "");
  if (!raw) return "";
  if (raw.startsWith("enc:v1:")) return raw;
  const ring = ensureEncryptionKeyRing(opts.now || Date.now());
  const kid = opts.kid && ring.keys[opts.kid] ? opts.kid : ring.activeKid;
  const keyBuf = Buffer.from(ring.keys[kid].keyB64, "base64");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuf, iv);
  const ct = Buffer.concat([cipher.update(raw, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${kid}:${iv.toString("base64")}:${tag.toString("base64")}:${ct.toString("base64")}`;
}
function decryptSensitiveValue(cipherOrPlain, opts = {}) {
  const s = String(cipherOrPlain ?? "");
  if (!s) return { plaintext: "", kid: "", encrypted: false, needsReencrypt: false };
  if (!s.startsWith("enc:v1:")) {
    return { plaintext: s, kid: "", encrypted: false, needsReencrypt: true };
  }
  const parts = s.split(":");
  if (parts.length !== 6) throw new Error("Invalid encrypted envelope format");
  const [, , kid, ivB64, tagB64, ctB64] = parts;
  const ring = ensureEncryptionKeyRing(opts.now || Date.now());
  const keyEntry = ring.keys[kid];
  if (!keyEntry) throw new Error(`Missing decryption key for kid=${kid}`);
  const decipher = crypto.createDecipheriv("aes-256-gcm", Buffer.from(keyEntry.keyB64, "base64"), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const pt = Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString("utf8");
  return { plaintext: pt, kid, encrypted: true, needsReencrypt: kid !== ring.activeKid };
}

function saveDocsToVault(mob, atts) {
  const m10 = String(mob || "").replace(/\D/g, "").slice(-10);
  if (m10.length !== 10 || !Array.isArray(atts) || !atts.length) return;
  if (!DB.vault || typeof DB.vault !== "object") DB.vault = {};
  const list = Array.isArray(DB.vault[m10]) ? DB.vault[m10].slice() : [];
  atts.forEach((a) => {
    if (!a || !a.dataUrl || String(a.dataUrl).length > 350000) return;
    const rawName = String(a.name || "Document").trim();
    const label = rawName.replace(/^\[([^\]]+)\].*$/, "$1").slice(0, 40) || rawName.slice(0, 40);
    const idx = list.findIndex((x) => x.label === label || x.name === rawName);
    const encDataUrl = encryptSensitiveValue(String(a.dataUrl));
    const entry = { id: "v_" + Date.now() + "_" + Math.floor(Math.random() * 999), label, name: rawName, mime: String(a.mime || "image/jpeg"), dataUrl: encDataUrl, ts: Date.now() };
    if (idx >= 0) list[idx] = entry;
    else list.unshift(entry);
  });
  DB.vault[m10] = list.slice(0, 6);
  const keys = Object.keys(DB.vault);
  if (keys.length > 150) delete DB.vault[keys[0]];
}

function buildCompactOrdersForCloud() {
  let list = DB.orders.slice(0, 60);
  if (JSON.stringify(list).length > 750000) {
    list = list.map((o, idx) => (o.status === "Done" || idx >= 15)
      ? { ...o, dataUrl: undefined, payProofUrl: undefined, attachments: Array.isArray(o.attachments) ? o.attachments.map((a) => ({ name: a.name, mime: a.mime })) : [] }
      : o);
  }
  return list;
}

function buildCompactVaultForCloud() {
  const out = {};
  let approxLen = 2;
  const entries = Object.entries(DB.vault && typeof DB.vault === "object" ? DB.vault : {});
  for (let i = entries.length - 1; i >= 0; i--) {
    const [mob, list] = entries[i];
    const s = JSON.stringify(list);
    if (approxLen + s.length > 680000) break;
    out[mob] = list;
    approxLen += s.length + mob.length + 6;
  }
  return out;
}

const _cloudSavedHashes = { rates: "", meta: "", orders: "", vault: "" };
function shouldPushCloudKey(slot, obj) {
  const raw = JSON.stringify(obj);
  const h = crypto.createHash("sha1").update(raw).digest("hex");
  if (_cloudSavedHashes[slot] === h) return false;
  _cloudSavedHashes[slot] = h;
  return true;
}

async function saveDb(opts = {}) {
  primaryWriteSeq++;
  redisCacheEpoch++;
  markReadYourWrites(opts.res || null, primaryWriteSeq);
  return withTraceSpan("db.save", "CLIENT", { "db.system": getCloudDbKind(), "db.operation": "save" }, async () => {
  await withTraceSpan("db.local.write", "CLIENT", { "db.system": "json_file", "db.operation": "write" }, async () => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify({ meta: DB.meta, rates: DB.rates, customCards: DB.customCards, customSubOpts: DB.customSubOpts, hiddenIds: DB.hiddenIds, serviceOverrides: DB.serviceOverrides, agents: DB.agents, refCredits: DB.refCredits, loyaltyPoints: DB.loyaltyPoints, upiReceipts: DB.upiReceipts.slice(0, 80), vault: DB.vault, trackPins: DB.trackPins, couponUsage: DB.couponUsage, agentPayouts: DB.agentPayouts.slice(0, 200), leads: DB.leads.slice(0, 100), archivedOrders: DB.archivedOrders.slice(0, 150), jobs: (DB.jobs || []).slice(0, 40), idempotencyKeys: DB.idempotencyKeys || {}, rzpCheckouts: DB.rzpCheckouts || {}, webhookEvents: DB.webhookEvents || {}, authSecret: DB.authSecret || "", refreshSessions: DB.refreshSessions || {}, encryptionKeyRing: DB.encryptionKeyRing || null, uploadQuarantine: DB.uploadQuarantine || {}, passkeys: DB.passkeys || [], passkeyRecoveryCodes: DB.passkeyRecoveryCodes || {}, orders: DB.orders.slice(0, 200), feedbacks: DB.feedbacks.slice(0, 100) }), "utf8");
      if (!opts.skipPitr) recordPitrChange({ pitrDir: opts.pitrDir, ts: opts.pitrTs });
    } catch (e) {
      logStructured("warn", "db.save_local_failed", { error: e?.message || "save_error" });
    }
  });
  if (!isRequestAborted() && getCloudDbKind() !== "local") {
    try {
      const hasRates = Object.keys(DB.rates).length > 0 || DB.customCards.length > 0 || Object.keys(DB.customSubOpts).length > 0 || DB.hiddenIds.length > 0 || Object.keys(DB.serviceOverrides).length > 0;
      const tasks = [];
      if (hasRates || opts.forceRates) {
        const ratesPayload = {
          rates: DB.rates,
          customCards: DB.customCards,
          customSubOpts: DB.customSubOpts,
          hiddenIds: DB.hiddenIds,
          serviceOverrides: DB.serviceOverrides,
          ratesUpdatedAt: Number(DB.meta.ratesUpdatedAt) || Date.now(),
          printBwRate: DB.meta.printBwRate,
          printColorRate: DB.meta.printColorRate,
          printDuplexRate: DB.meta.printDuplexRate,
          printLegalRate: DB.meta.printLegalRate,
          printA3Rate: DB.meta.printA3Rate,
          printBindingRate: DB.meta.printBindingRate
        };
        if (opts.forceRates || shouldPushCloudKey("rates", ratesPayload)) {
          tasks.push(cloudDbSet("parth_portal_rates_v1", ratesPayload));
        }
      }
      // Never overwrite cloud meta/orders if startup hydration failed (unless explicit sync-config)
      if (cloudHydratedOk || opts.forceMeta) {
        const metaPayload = { meta: DB.meta, rates: DB.rates, customCards: DB.customCards, customSubOpts: DB.customSubOpts, hiddenIds: DB.hiddenIds, serviceOverrides: DB.serviceOverrides, agents: DB.agents, refCredits: DB.refCredits, loyaltyPoints: DB.loyaltyPoints, upiReceipts: DB.upiReceipts.slice(0, 80), trackPins: DB.trackPins, couponUsage: DB.couponUsage, agentPayouts: DB.agentPayouts.slice(0, 200), leads: DB.leads.slice(0, 100), feedbacks: DB.feedbacks.slice(0, 100) };
        const ordersPayload = buildCompactOrdersForCloud();
        const vaultPayload = buildCompactVaultForCloud();
        if (opts.forceMeta || shouldPushCloudKey("meta", metaPayload)) {
          tasks.push(cloudDbSet("parth_portal_meta_v1", metaPayload));
        }
        if (shouldPushCloudKey("orders", ordersPayload)) {
          tasks.push(cloudDbSet("parth_portal_orders_v1", ordersPayload));
        }
        if (shouldPushCloudKey("vault", vaultPayload)) {
          tasks.push(cloudDbSet("parth_portal_vault_v1", vaultPayload));
        }
      }
      if (tasks.length) await Promise.all(tasks);
    } catch (e) {
      logStructured("warn", "db.save_cloud_failed", { error: e?.message || "cloud_save_error" });
    }
  }
  await invalidatePublicReadCache();
  });
}
loadDb();
const cloudHydratePromise = hydrateCloudDb();

function validateScanPrintSpec(ps) {
  const s = (ps && typeof ps === "object") ? ps : {};
  const rawPg = s.pagesPerCopy != null ? Number(s.pagesPerCopy) : 1;
  const rawCp = s.copies != null ? Number(s.copies) : 1;
  if (!Number.isFinite(rawPg) || rawPg < 1 || rawPg > 500 || Math.floor(rawPg) !== rawPg) {
    return { ok: false, error: "पानांची संख्या १ ते ५०० मध्ये पूर्ण संख्या असणे आवश्यक आहे." };
  }
  if (!Number.isFinite(rawCp) || rawCp < 1 || rawCp > 100 || Math.floor(rawCp) !== rawCp) {
    return { ok: false, error: "कॉपी संख्या १ ते १०० मध्ये पूर्ण संख्या असणे आवश्यक आहे." };
  }
  return { ok: true, rate: calcScanPrintServerRate({ ...s, pagesPerCopy: rawPg, copies: rawCp }) };
}

function calcScanPrintServerRate(ps) {
  const s = ps || {};
  const bwR = Math.max(1, Number(DB.meta.printBwRate) || 2);
  const colR = Math.max(2, Number(DB.meta.printColorRate) || 10);
  const dupR = Math.max(1, Number(DB.meta.printDuplexRate) || 3);
  const legR = Math.max(1, Number(DB.meta.printLegalRate) || 3);
  const a3R = Math.max(2, Number(DB.meta.printA3Rate) || 15);
  const bindR = Math.max(0, Number(DB.meta.printBindingRate) || 30);
  const pg = Math.max(1, Math.min(500, Math.round(Number(s.pagesPerCopy) || 1)));
  const cp = Math.max(1, Math.min(100, Math.round(Number(s.copies) || 1)));
  let pageCost = 0;
  if (s.paperSize === "A3") pageCost = pg * a3R * (s.mode === "color" ? 2 : 1);
  else if (s.mode === "color") pageCost = pg * colR;
  else if (s.paperSize === "Legal") pageCost = pg * legR;
  else if (s.sides === "duplex") pageCost = Math.ceil(pg / 2) * dupR;
  else pageCost = pg * bwR;
  return Math.max(1, Math.round(pageCost * cp + (s.binding ? bindR : 0)));
}

function resolveCardRate(overrideVal, fallbackVal) {
  if (overrideVal != null && overrideVal !== "" && !isNaN(Number(overrideVal)) && Number(overrideVal) >= 0) {
    return Number(overrideVal);
  }
  if (fallbackVal != null && fallbackVal !== "" && !isNaN(Number(fallbackVal)) && Number(fallbackVal) >= 0) {
    return Number(fallbackVal);
  }
  return 50;
}

const DEFAULT_POPULAR_IDS = new Set(["newpan", "satbara", "aath_a", "farmercard", "pmkisan", "mahila_shetkari", "mahasarathi", "aadhaar"]);
function isCardPopular(c) {
  return !!(c && (typeof c.popular === "boolean" ? c.popular : DEFAULT_POPULAR_IDS.has(c.id)));
}

function getEffectiveCards() {
  const customList = Array.isArray(DB.customCards) ? DB.customCards : [];
  const mergedBase = [...CARDS];
  customList.forEach((cc) => {
    // Skip legacy custom Mahila Shetkari card now superseded by built-in "mahila_shetkari"
    if (cc && /mahila\s*shetkari|महिला\s*शेतकरी/i.test(String(cc.lbl || ""))) return;
    if (cc && cc.id && !mergedBase.some((x) => x.id === cc.id)) {
      mergedBase.push(cc);
    }
  });
  const hiddenSet = new Set(Array.isArray(DB.hiddenIds) ? DB.hiddenIds.map(String) : []);
  const ovMap = (DB.serviceOverrides && typeof DB.serviceOverrides === "object") ? DB.serviceOverrides : {};
  const subMap = (DB.customSubOpts && typeof DB.customSubOpts === "object") ? DB.customSubOpts : {};
  const mapped = mergedBase.filter((c) => c && c.id && !hiddenSet.has(c.id)).map((c) => {
    const ov = (ovMap[c.id] && typeof ovMap[c.id] === "object") ? ovMap[c.id] : {};
    const baseSubs = Array.isArray(c.subOpts) ? c.subOpts : [];
    const extraSubs = Array.isArray(subMap[c.id]) ? subMap[c.id] : [];
    const allSubs = [...baseSubs];
    extraSubs.forEach((es) => {
      if (es && es.sid && !allSubs.some((x) => x.sid === es.sid)) allSubs.push(es);
    });
    const visSubs = allSubs.filter((s) => s && s.sid && !hiddenSet.has(`${c.id}__${s.sid}`)).map((s) => {
      const sov = (ovMap[`${c.id}__${s.sid}`] && typeof ovMap[`${c.id}__${s.sid}`] === "object") ? ovMap[`${c.id}__${s.sid}`] : {};
      return {
        ...s,
        ...(sov.lbl ? { lbl: sov.lbl } : {}),
        ...(sov.feeNote != null ? { feeNote: sov.feeNote } : {}),
        ...(sov.mode ? { mode: sov.mode } : {}),
        ...(typeof sov.eta === "string" && sov.eta.trim() ? { eta: sov.eta.trim() } : {}),
        ...(typeof sov.customerBanner === "string" ? { customerBanner: sov.customerBanner } : {}),
        ...(typeof sov.showDecl === "boolean" ? { showDecl: sov.showDecl } : {}),
        ...(Array.isArray(sov.docs) ? { docs: sov.docs } : {}),
        ...(Array.isArray(sov.docSlots) ? { docSlots: sov.docSlots } : {}),
        ...(Array.isArray(sov.customFields) ? { customFields: sov.customFields } : {}),
        ...(Array.isArray(sov.customQuestions) ? { customQuestions: sov.customQuestions } : {}),
        rate: resolveCardRate(DB.rates[`${c.id}__${s.sid}`], s.rate)
      };
    });
    const mainEffective = {
      ...c,
      ...(ov.lbl ? { lbl: ov.lbl, customLbl: true } : {}),
      ...(ov.ic ? { ic: ov.ic } : {}),
      ...(ov.cat ? { cat: ov.cat } : {}),
      ...(ov.feeNote != null ? { feeNote: ov.feeNote } : {}),
      ...(ov.mode ? { defMode: ov.mode } : {}),
      ...(typeof ov.eta === "string" && ov.eta.trim() ? { eta: ov.eta.trim() } : {}),
      ...(typeof ov.customerBanner === "string" ? { customerBanner: ov.customerBanner } : {}),
      ...(typeof ov.showDecl === "boolean" ? { showDecl: ov.showDecl } : {}),
      ...(Array.isArray(ov.docs) ? { docs: ov.docs } : {}),
      ...(Array.isArray(ov.docSlots) ? { docSlots: ov.docSlots } : {}),
      ...(Array.isArray(ov.customFields) ? { customFields: ov.customFields } : {}),
      ...(Array.isArray(ov.customQuestions) ? { customQuestions: ov.customQuestions } : {}),
      ...(typeof ov.popular === "boolean" ? { popular: ov.popular } : {}),
      rate: resolveCardRate(DB.rates[c.id], c.rate)
    };
    let finalSubs = visSubs;
    if (baseSubs.length === 0 && visSubs.length > 0 && !visSubs.some((s) => s.sid === "__main__")) {
      finalSubs = [{
        sid: "__main__",
        lbl: mainEffective.lbl,
        rate: mainEffective.rate,
        mode: mainEffective.defMode || "no_pdf",
        feeNote: mainEffective.feeNote || "",
        ...(mainEffective.eta ? { eta: mainEffective.eta } : {}),
        ...(mainEffective.customerBanner ? { customerBanner: mainEffective.customerBanner } : {}),
        ...(typeof mainEffective.showDecl === "boolean" ? { showDecl: mainEffective.showDecl } : {}),
        docs: Array.isArray(mainEffective.docs) ? mainEffective.docs : [],
        docSlots: Array.isArray(mainEffective.docSlots) ? mainEffective.docSlots : [],
        ...(Array.isArray(mainEffective.customFields) ? { customFields: mainEffective.customFields } : {}),
        ...(Array.isArray(mainEffective.customQuestions) ? { customQuestions: mainEffective.customQuestions } : {})
      }, ...visSubs];
    }
    return {
      ...mainEffective,
      subOpts: finalSubs.length ? finalSubs : undefined
    };
  });
  return mapped.sort((a, b) => (isCardPopular(b) ? 1 : 0) - (isCardPopular(a) ? 1 : 0));
}

function escHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function safeHttpUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const parsed = new URL(s);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") ? parsed.toString() : "";
  } catch {
    return "";
  }
}

const BAD_KEYS = new Set([
  "__proto__", "constructor", "prototype",
  "role", "isAdmin", "admin", "ownerId", "userId", "owner",
  "credits", "loyaltyPoints", "refCredits",
  "razorpayVerified", "upiAutoVerified", "upiMismatchWarning",
  "rate", "baseRate", "price", "discount", "agentComm",
  "status", "paymentStatus", "pinHash", "authSecret", "secret"
]);

const ROLE_FIELD_PERMISSIONS = Object.freeze({
  public: Object.freeze({
    writableOrder: new Set([
      "clientOrderId", "requestMode", "cardType", "subOptId",
      "customerName", "mobile", "password", "couponCode", "useLoyalty",
      "agentCode", "isUrgent", "advanceMode", "visitSlot", "deliveryMode",
      "fileName", "mime", "dataUrl", "attachments", "details",
      "payMethod", "utr", "payProofUrl", "razorpayOrderId", "razorpayPaymentId", "razorpaySignature",
      "_hp", "_formLoadedAt", "botChallengeToken", "botChallengeAnswer"
    ]),
    writableCart: new Set([
      "items", "couponCode", "clientOrderId", "payMethod", "utr", "payProofUrl",
      "razorpayOrderId", "razorpayPaymentId", "razorpaySignature", "agentCode"
    ]),
    writableCartItem: new Set([
      "cardType", "subOptId", "requestMode", "customerName", "mobile", "password",
      "fileName", "mime", "dataUrl", "attachments", "details"
    ]),
    writableAttachment: new Set(["key", "name", "mime", "kb", "dataUrl", "thumbUrl", "proofType"]),
    readableOrder: new Set([
      "id", "token", "cardType", "subOptId", "cardLabel", "rate", "discount", "couponCode",
      "isUrgent", "advanceMode", "extraFeeReq", "extraFeeNote", "extraFeePaid", "dueAmt",
      "govtFee", "govtAppNo", "deliveryStatus", "visitSlot", "deliveryMode", "expectedReadyStr",
      "correctionTicket", "correctionNote", "docStatus", "attNames", "comboSteps",
      "otpRequested", "otpRequestNote", "customerOtpEntered", "postTrackingNo", "postCarrier",
      "refundInfo", "hasPickupSignature", "editRequest", "auditLog",
      "hasSubmissionProof", "submissionProofName", "submissionProofTs",
      "hasGovtChallan", "govtChallanName", "payMethod", "utr", "razorpayVerified",
      "customerName", "mobile", "details", "status", "statusNote", "ts",
      "hasReadyPdf", "readyFileName", "mediaUrls"
    ])
  }),
  agent: Object.freeze({
    writableResubmit: new Set(["id", "q", "agentCode", "agentPin", "files", "attachments", "dataUrl", "fileName", "mime", "utr", "correctedDetails", "note"]),
    readableOrder: new Set(["id", "token", "cardLabel", "rate", "customerName", "mobile", "status", "statusNote", "agentComm", "hasReadyPdf", "mediaUrls", "ts"])
  }),
  admin: Object.freeze({
    writableOrderUpdate: new Set(["id", "token", "version", "expectedVersion", "customerName", "mobile", "rate", "internalNote", "isUrgent", "details"]),
    writableLeadStatus: new Set(["Pending", "Contacted", "Closed", "Converted"]),
    readableOrder: new Set([
      "id", "token", "version", "clientOrderId", "razorpayOrderId", "paymentStatus", "cartGroupId",
      "requestMode", "cardType", "subOptId", "cardLabel", "rate", "baseRate", "discount", "couponCode",
      "agentCode", "agentName", "agentComm", "customerName", "mobile",
      "payMethod", "utr", "razorpayVerified", "upiAutoVerified", "upiMismatchWarning", "upiMatchedBank",
      "razorpayPaymentId", "fileName", "mime", "dataUrl", "attachments", "payProofUrl", "details",
      "visitSlot", "deliveryMode", "expectedReadyStr", "isUrgent", "advanceMode", "dueAmt", "govtFee",
      "govtAppNo", "deliveryStatus", "correctionTicket", "correctionNote", "docStatus", "comboSteps",
      "otpRequested", "otpRequestNote", "customerOtp", "postTrackingNo", "postCarrier",
      "refundInfo", "editRequest", "handoverNote", "claimedBy", "assignedStaff", "internalNote",
      "auditLog", "status", "statusNote", "statusUpdatedAt", "resubmittedAt", "ts", "ratedStars",
      "hasReadyPdf", "readyFileName", "hasSubmissionProof", "submissionProofName",
      "hasGovtChallan", "govtChallanName", "hasPickupSignature", "hasPayProof", "hasDataUrl", "linkedOrders"
    ])
  })
});

function pickAllowedFields(src, allowedSet) {
  if (!src || typeof src !== "object" || Array.isArray(src)) return {};
  const out = {};
  for (const k of allowedSet) {
    if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined) {
      out[k] = src[k];
    }
  }
  return out;
}

function pickAttachmentFields(att, safeMime) {
  const picked = pickAllowedFields(att, ROLE_FIELD_PERMISSIONS.public.writableAttachment);
  const cleanThumb = typeof picked.thumbUrl === "string" && /^data:image\/webp;base64,[A-Za-z0-9+/=\s]{1,90000}$/.test(picked.thumbUrl)
    ? picked.thumbUrl
    : undefined;
  return {
    ...(typeof picked.key === "string" && picked.key.trim() ? { key: picked.key.trim().slice(0, 60) } : {}),
    name: String(picked.name || "doc").slice(0, 80),
    mime: safeMime,
    ...(Number.isFinite(Number(picked.kb)) && Number(picked.kb) >= 0 ? { kb: Math.min(16384, Math.round(Number(picked.kb))) } : {}),
    ...(typeof picked.proofType === "string" && picked.proofType.trim() ? { proofType: picked.proofType.trim().slice(0, 80) } : {}),
    ...(cleanThumb ? { thumbUrl: cleanThumb } : {}),
    dataUrl: String(picked.dataUrl || "")
  };
}

function getRecordVersion(rec) {
  const n = Number(rec && rec.version);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}
function extractExpectedVersion(req, rawBody) {
  const fromBody = rawBody && (rawBody.expectedVersion != null ? rawBody.expectedVersion : rawBody.version);
  let raw = fromBody;
  if ((raw == null || raw === "") && req && req.headers && req.headers["if-match"] != null) {
    raw = String(req.headers["if-match"]).replace(/^W\//i, "").replace(/^["']+|["']+$/g, "").trim();
  }
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return -1;
  return Math.floor(n);
}
function buildVersionConflictPayload(expectedVersion, currentVersion, serverRecord, yourDraft) {
  return {
    ok: false,
    conflict: true,
    code: "VERSION_CONFLICT",
    error: `⚠️ हे रेकॉर्ड दुसऱ्याने आधीच अपडेट केले आहे (सर्व्हर आवृत्ती v${currentVersion}, तुमची आवृत्ती v${expectedVersion}). तुमचा मसुदा सुरक्षित ठेवला आहे.`,
    expectedVersion,
    currentVersion,
    serverRecord,
    yourDraft
  };
}
function serializeOrderForRole(o, role = "customer", opts = {}) {
  if (!o || typeof o !== "object") return null;
  if (role === "admin") {
    const out = {};
    for (const k of ROLE_FIELD_PERMISSIONS.admin.readableOrder) {
      if (o[k] !== undefined) out[k] = o[k];
    }
    out.version = getRecordVersion(o);
    out.hasReadyPdf = !!(o.readyFile && o.readyFile.dataUrl);
    out.readyFileName = o.readyFile?.name || "";
    out.hasSubmissionProof = !!(o.submissionProof && o.submissionProof.dataUrl);
    out.submissionProofName = o.submissionProof?.name || "";
    out.hasGovtChallan = !!(o.govtChallan && o.govtChallan.dataUrl);
    out.govtChallanName = o.govtChallan?.name || "";
    out.hasPickupSignature = !!o.pickupSignature;
    out.hasPayProof = !!o.payProofUrl;
    out.hasDataUrl = !!o.dataUrl;
    if (Array.isArray(opts.linkedOrders)) out.linkedOrders = opts.linkedOrders;
    if (opts.compact) {
      delete out.payProofUrl;
      delete out.dataUrl;
      out.attachments = Array.isArray(o.attachments)
        ? o.attachments.map((a) => ({ name: a.name || "", mime: a.mime || "", kb: a.kb || 0, hasData: !!a.dataUrl }))
        : [];
    }
    return out;
  }
  return null;
}
function paginateArray(arr, u, defaultLimit = 50, maxLimit = 100) {
  const list = Array.isArray(arr) ? arr : [];
  const rawLim = Number(u?.searchParams?.get("limit") || defaultLimit);
  const limit = Math.min(maxLimit, Math.max(1, Number.isFinite(rawLim) && rawLim > 0 ? Math.floor(rawLim) : defaultLimit));
  const rawPage = Number(u?.searchParams?.get("page") || 0);
  const hasOffset = u?.searchParams?.has("offset");
  const rawOff = hasOffset ? Number(u.searchParams.get("offset") || 0) : (rawPage >= 1 ? (Math.floor(rawPage) - 1) * limit : 0);
  const offset = Math.max(0, Number.isFinite(rawOff) ? Math.floor(rawOff) : 0);
  const items = list.slice(offset, offset + limit);
  const totalCount = list.length;
  const hasMore = offset + items.length < totalCount;
  return {
    items,
    totalCount,
    offset,
    limit,
    page: Math.floor(offset / limit) + 1,
    hasMore,
    nextOffset: offset + items.length
  };
}
function sanitizeOrderDetails(raw, depth = 0) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || depth > 2) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 60) break;
    const key = String(k).slice(0, 50);
    if (BAD_KEYS.has(key)) continue;
    if (typeof v === "string") {
      out[key] = v.slice(0, 600);
      count++;
    } else if (typeof v === "number" && Number.isFinite(v)) {
      out[key] = v;
      count++;
    } else if (typeof v === "boolean") {
      out[key] = v;
      count++;
    } else if (v && typeof v === "object" && !Array.isArray(v) && depth < 2) {
      out[key] = sanitizeOrderDetails(v, depth + 1);
      count++;
    }
  }
  return out;
}

const ALLOWED_UPLOAD_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv"
]);
const SAFE_DL_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv"
]);
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const EICAR_SIG = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

function scanUploadBuffer(buf, mime = "", fileName = "") {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || "");
  if (!b.length) return { clean: false, threat: "empty_file", reason: "रिकामी फाईल स्वीकारली जात नाही." };
  const headHex = b.subarray(0, 8).toString("hex");
  const headAscii = b.subarray(0, 4096).toString("latin1");
  const fullAscii = b.length <= 512 * 1024 ? b.toString("latin1") : (b.subarray(0, 256 * 1024).toString("latin1") + b.subarray(b.length - 256 * 1024).toString("latin1"));

  if (fullAscii.includes(EICAR_SIG)) {
    return { clean: false, threat: "eicar_test_signature", reason: "सुरक्षा स्कॅन: फाईलमध्ये व्हायरस सिग्नेचर आढळले." };
  }
  if (b[0] === 0x4d && b[1] === 0x5a) {
    return { clean: false, threat: "pe_executable", reason: "सुरक्षा स्कॅन: EXE/DLL प्रोग्राम फाईल स्वीकारली जात नाही." };
  }
  if (headHex.startsWith("7f454c46") || headHex.startsWith("cafebabe") || headHex.startsWith("feedface") || headHex.startsWith("cefaedfe")) {
    return { clean: false, threat: "native_binary", reason: "सुरक्षा स्कॅन: बायनरी एक्झिक्युटेबल फाईल ब्लॉक केली आहे." };
  }
  if (headAscii.startsWith("#!/")) {
    return { clean: false, threat: "shell_script", reason: "सुरक्षा स्कॅन: शेल स्क्रिप्ट फाईल ब्लॉक केली आहे." };
  }
  if (/(?:<script\b|<iframe\b|<?php|onerror\s*=|onload\s*=|javascript:)/i.test(fullAscii)) {
    return { clean: false, threat: "embedded_script", reason: "सुरक्षा स्कॅन: फाईलमध्ये संशयास्पद स्क्रिप्ट/कोड आढळला." };
  }
  const mLow = String(mime || "").toLowerCase();
  if (mLow === "application/pdf") {
    if (!headAscii.startsWith("%PDF-")) {
      return { clean: false, threat: "invalid_pdf_header", reason: "सुरक्षा स्कॅन: अवैध PDF हेडर." };
    }
    if (/\/(?:JavaScript|JS|Launch|OpenAction|EmbeddedFiles?)\b/i.test(fullAscii)) {
      return { clean: false, threat: "malicious_pdf_action", reason: "सुरक्षा स्कॅन: PDF मध्ये अ‍ॅक्टिव्ह स्क्रिप्ट/अ‍ॅक्शन ब्लॉक केली आहे." };
    }
  }
  if (mLow.startsWith("image/") && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    return { clean: false, threat: "zip_disguised_as_image", reason: "सुरक्षा स्कॅन: इमेजच्या नावाखाली लपवलेली ZIP फाईल ब्लॉक केली आहे." };
  }
  if (process.env.STRICT_UPLOAD_MAGIC === "1") {
    if (mLow === "image/png" && !headHex.startsWith("89504e47")) return { clean: false, threat: "magic_mismatch", reason: "PNG हेडर जुळत नाही." };
    if ((mLow === "image/jpeg" || mLow === "image/jpg") && !headHex.startsWith("ffd8ff")) return { clean: false, threat: "magic_mismatch", reason: "JPEG हेडर जुळत नाही." };
  }
  const cleanName = String(fileName || "");
  if (/\.(?:exe|bat|cmd|sh|ps1|vbs|js|jar|apk|msi|scr|com)(?:$|\s)/i.test(cleanName)) {
    return { clean: false, threat: "dangerous_extension", reason: "सुरक्षा स्कॅन: धोकादायक फाईल एक्सटेंशन." };
  }
  return { clean: true, threat: "", sha256: crypto.createHash("sha256").update(b).digest("hex").slice(0, 24) };
}

function quarantineUploadFile(fileObj, ownerRef = {}) {
  if (!DB.uploadQuarantine || typeof DB.uploadQuarantine !== "object") DB.uploadQuarantine = {};
  const qid = "q_" + Date.now() + "_" + crypto.randomBytes(4).toString("hex");
  const raw = String(fileObj?.dataUrl || "");
  const mime = String(fileObj?.mime || "");
  const name = String(fileObj?.name || "upload");
  const b64Part = raw.includes(",") ? raw.split(",")[1] : "";
  const buf = Buffer.from(b64Part, "base64");
  const rec = {
    id: qid,
    name,
    mime,
    sizeBytes: buf.length,
    scanStatus: "quarantined", // locked away until scanner marks "clean" or "blocked"
    threat: "",
    sha256: "",
    ownerId: String(ownerRef.id || ""),
    kind: String(ownerRef.kind || "attachment"),
    lockedDataUrl: encryptSensitiveValue(raw),
    createdAt: Date.now(),
    scannedAt: 0
  };
  DB.uploadQuarantine[qid] = rec;
  const qKeys = Object.keys(DB.uploadQuarantine);
  if (qKeys.length > 200) delete DB.uploadQuarantine[qKeys[0]];
  return rec;
}

function scanQuarantinedUpload(qid) {
  const rec = (DB.uploadQuarantine && typeof DB.uploadQuarantine === "object") ? DB.uploadQuarantine[qid] : null;
  if (!rec) return { ok: false, error: "Quarantine record not found" };
  const raw = rec.lockedDataUrl ? decryptSensitiveValue(rec.lockedDataUrl).plaintext : "";
  const m = raw.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  const buf = m ? Buffer.from(m[2], "base64") : Buffer.alloc(0);
  const verdict = scanUploadBuffer(buf, rec.mime || (m ? m[1] : ""), rec.name);
  rec.scannedAt = Date.now();
  if (!verdict.clean) {
    rec.scanStatus = "blocked";
    rec.threat = verdict.threat;
    rec.lockedDataUrl = ""; // purge infected payload from storage immediately
    logStructured("warn", "upload.malware_blocked", { qid, threat: verdict.threat, ownerId: rec.ownerId });
    return { ok: false, scanStatus: "blocked", threat: verdict.threat, reason: verdict.reason };
  }
  rec.scanStatus = "clean";
  rec.sha256 = verdict.sha256;
  return { ok: true, scanStatus: "clean", sha256: verdict.sha256, dataUrl: raw };
}

function isFileSafeToServe(fileObj) {
  if (!fileObj || typeof fileObj !== "object") return false;
  if (fileObj.scanStatus === "quarantined" || fileObj.scanStatus === "blocked") return false;
  return true;
}

function validateUploadDataUrl(dataUrl, declaredMime = "", maxBytes = MAX_UPLOAD_BYTES, opts = {}) {
  const s = String(dataUrl || "");
  if (!s) return { ok: false, error: "फाईल डेटा रिकामा आहे." };
  const m = s.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) return { ok: false, error: "अवैध फाईल फॉरमॅट. फक्त PDF, JPG, PNG, WEBP चालेल." };
  const mime = m[1].toLowerCase();
  if (!ALLOWED_UPLOAD_MIMES.has(mime)) {
    return { ok: false, error: `हा फाईल प्रकार (${mime}) सुरक्षित नाही. फक्त PDF, JPG, PNG, WEBP अपलोड करा.` };
  }
  if (declaredMime) {
    const dm = String(declaredMime).toLowerCase().trim();
    if (dm && dm !== "application/octet-stream" && !ALLOWED_UPLOAD_MIMES.has(dm)) {
      return { ok: false, error: `अवैध MIME प्रकार (${dm}). फक्त PDF, JPG, PNG, WEBP चालेल.` };
    }
  }
  const b64Clean = m[2].replace(/\s+/g, "");
  if (!b64Clean.length) return { ok: false, error: "फाईल डेटा रिकामा आहे." };
  const pad = b64Clean.endsWith("==") ? 2 : (b64Clean.endsWith("=") ? 1 : 0);
  const byteLen = Math.floor((b64Clean.length * 3) / 4) - pad;
  if (byteLen <= 0 || byteLen > maxBytes) {
    return { ok: false, error: `फाईलचा आकार कमाल ${Math.round(maxBytes / (1024 * 1024))}MB पेक्षा जास्त नसावा.` };
  }
  if (!opts.skipMalwareScan) {
    const rawBuf = Buffer.from(b64Clean, "base64");
    const verdict = scanUploadBuffer(rawBuf, mime, opts.fileName || "");
    if (!verdict.clean) {
      logStructured("warn", "upload.malware_rejected", { threat: verdict.threat, mime });
      return { ok: false, malwareBlocked: true, threat: verdict.threat, error: verdict.reason };
    }
  }
  return { ok: true, mime, byteLen };
}

const STATIC_ASSET_CACHE = new Map();
function computeWeakEtag(buf) {
  const hash = crypto.createHash("sha1").update(buf).digest("base64url").slice(0, 14);
  return `W/"${buf.length}-${hash}"`;
}
function acceptsBrotli(req) {
  return !!(req && typeof zlib.brotliCompressSync === "function" && /\bbr\b/i.test(String(req.headers["accept-encoding"] || "")));
}
function acceptsGzip(req) {
  return !!(req && /\bgzip\b/i.test(String(req.headers["accept-encoding"] || "")));
}
function isCompressibleMime(mime) {
  const m = String(mime || "").toLowerCase();
  return m.includes("text/") || m.includes("javascript") || m.includes("json") || m.includes("svg") || m.includes("manifest");
}
function sendCompressed(req, res, status, contentType, bodyBuf, extraHeaders = {}) {
  const buf = Buffer.isBuffer(bodyBuf) ? bodyBuf : Buffer.from(String(bodyBuf || ""), "utf8");
  const cc = String(extraHeaders["Cache-Control"] || "no-store, no-cache, must-revalidate");
  const canEtag = !/no-store/i.test(cc) && status === 200;
  const etag = canEtag ? (extraHeaders.ETag || computeWeakEtag(buf)) : "";
  if (etag && req && req.headers["if-none-match"] === etag) {
    res.writeHead(304, { "ETag": etag, "Cache-Control": cc, "Vary": "Accept-Encoding" });
    return res.end();
  }
  const eligible = !extraHeaders["Content-Encoding"] && buf.length >= 1024 && isCompressibleMime(contentType);
  const useBr = eligible && acceptsBrotli(req);
  const useGz = eligible && !useBr && acceptsGzip(req);
  const out = useBr
    ? (extraHeaders._preBr || zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }))
    : (useGz ? (extraHeaders._preGzip || zlib.gzipSync(buf, { level: 6 })) : buf);
  const headers = {
    "Content-Type": contentType,
    "Content-Length": out.length,
    "Vary": "Accept-Encoding",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...extraHeaders
  };
  delete headers._preGzip;
  delete headers._preBr;
  if (etag) headers.ETag = etag;
  if (useBr) headers["Content-Encoding"] = "br";
  else if (useGz) headers["Content-Encoding"] = "gzip";
  res.writeHead(status, headers);
  res.end(req && req.method === "HEAD" ? undefined : out);
}
function sendStaticFile(req, res, filePath, contentType, cacheControl = "public, max-age=300, must-revalidate", extraHeaders = {}) {
  if (!fs.existsSync(filePath)) return false;
  const st = fs.statSync(filePath);
  const cacheKey = filePath;
  let entry = STATIC_ASSET_CACHE.get(cacheKey);
  if (!entry || entry.mtimeMs !== st.mtimeMs || entry.size !== st.size) {
    const raw = fs.readFileSync(filePath);
    const comp = raw.length >= 1024 && isCompressibleMime(contentType);
    const gz = comp ? zlib.gzipSync(raw, { level: 6 }) : null;
    const br = (comp && typeof zlib.brotliCompressSync === "function")
      ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
      : null;
    entry = { mtimeMs: st.mtimeMs, size: st.size, raw, gz, br, etag: computeWeakEtag(raw) };
    STATIC_ASSET_CACHE.set(cacheKey, entry);
  }
  sendCompressed(req, res, 200, contentType, entry.raw, {
    "Cache-Control": cacheControl,
    "ETag": entry.etag,
    _preGzip: entry.gz,
    _preBr: entry.br,
    ...extraHeaders
  });
  return true;
}

function sendJson(res, status, obj, extraHeaders = {}) {
  if (!res || res.headersSent || res.writableEnded) return;
  const payloadObj = (status >= 400 && obj && typeof obj === "object" && !Array.isArray(obj) && res._cid && !obj.correlationId)
    ? { ...obj, correlationId: res._cid }
    : obj;
  const body = Buffer.from(JSON.stringify(payloadObj), "utf8");
  const autoHdrs = {};
  if (res._cid) autoHdrs["X-Correlation-Id"] = res._cid;
  if (res._rywSeq) autoHdrs["X-RYW-Seq"] = String(res._rywSeq);
  if (res._rywCookieVal) {
    const rywCookie = buildReadYourWritesCookie(res._req, res._rywCookieVal);
    if (extraHeaders && extraHeaders["Set-Cookie"]) {
      const prev = Array.isArray(extraHeaders["Set-Cookie"]) ? extraHeaders["Set-Cookie"] : [extraHeaders["Set-Cookie"]];
      autoHdrs["Set-Cookie"] = [...prev, rywCookie];
    } else {
      autoHdrs["Set-Cookie"] = rywCookie;
    }
  }
  if (status === 429 && !extraHeaders["Retry-After"]) {
    autoHdrs["Retry-After"] = String(Math.max(1, Number(obj?.retryAfterSec) || 60));
  }
  const mergedHdrs = {
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Shop-Pin, X-Idempotency-Key, X-Correlation-Id, X-RYW-Token",
    "Access-Control-Expose-Headers": "Retry-After, ETag, X-Correlation-Id, X-Cache, X-Read-Source, X-RYW-Seq",
    ...autoHdrs,
    ...extraHeaders
  };
  if (autoHdrs["Set-Cookie"] && extraHeaders && extraHeaders["Set-Cookie"]) {
    mergedHdrs["Set-Cookie"] = autoHdrs["Set-Cookie"];
  }
  return sendCompressed(res._req || null, res, status, "application/json; charset=utf-8", body, mergedHdrs);
}

const JOB_RUNTIME_FLAGS = new Map();
const QUEUE_LIMITS = Object.freeze({
  minWorkers: 1,
  maxWorkers: Math.max(1, Math.min(8, Number(process.env.QUEUE_MAX_WORKERS) || 4)),
  scaleUpWaitMs: Math.max(20, Number(process.env.QUEUE_SCALE_WAIT_MS) || 60000),
  scaleDownDelayMs: Math.max(20, Number(process.env.QUEUE_SCALE_DOWN_MS) || 30000)
});

const DEFAULT_DB_BATCH_SIZE = 20;
async function executeBatchWrites(rows, applyRowFn, opts = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const batchSize = Math.min(50, Math.max(1, Math.floor(Number(opts.batchSize) || DEFAULT_DB_BATCH_SIZE)));
  const allowPartial = opts.allowPartial !== false;
  const commitChunkFn = typeof opts.commitChunkFn === "function" ? opts.commitChunkFn : null;
  const stopIfFn = typeof opts.stopIfFn === "function" ? opts.stopIfFn : null;

  const succeeded = [];
  const failedRows = [];
  let batchesExecuted = 0;

  for (let start = 0; start < list.length; start += batchSize) {
    if (stopIfFn && stopIfFn()) break;
    const chunk = list.slice(start, start + batchSize);
    const chunkSucceeded = [];
    for (let offset = 0; offset < chunk.length; offset++) {
      if (stopIfFn && stopIfFn()) break;
      const rowIndex = start + offset;
      try {
        const res = await applyRowFn(chunk[offset], rowIndex);
        if (res && res.ok === false) {
          if (!allowPartial) {
            throw Object.assign(new Error(res.error || `Row ${rowIndex + 1} failed`), { rowIndex });
          }
          failedRows.push({ rowIndex, error: String(res.error || "Invalid row"), ref: String(res.ref || "") });
        } else if (res !== null && res !== undefined) {
          chunkSucceeded.push(res.item !== undefined ? res.item : res);
        }
      } catch (e) {
        if (!allowPartial) throw e;
        failedRows.push({ rowIndex, error: sanitizeDiagStr(e?.message || "Row write failed") });
      }
    }
    if (chunkSucceeded.length > 0 && commitChunkFn) {
      await commitChunkFn(chunkSucceeded, batchesExecuted);
    }
    succeeded.push(...chunkSucceeded);
    batchesExecuted++;
  }
  return {
    ok: failedRows.length === 0,
    partialSuccess: succeeded.length > 0 && failedRows.length > 0,
    batchSize,
    batchesExecuted,
    totalRows: list.length,
    succeededCount: succeeded.length,
    failedCount: failedRows.length,
    succeeded,
    failedRows
  };
}

function createDurableJob(type, total = 0, opts = {}) {
  if (!Array.isArray(DB.jobs)) DB.jobs = [];
  const idemKey = String(opts.idempotencyKey || "").trim().slice(0, 120);
  if (idemKey) {
    const existing = DB.jobs.find((j) => j && j.idempotencyKey === idemKey && j.status !== "failed" && j.status !== "cancelled");
    if (existing) {
      return existing;
    }
  }
  const now = Number(opts.enqueuedAt) || Date.now();
  const job = {
    id: "job_" + now + "_" + crypto.randomBytes(3).toString("hex"),
    type: String(type || "task"),
    status: String(opts.initialStatus || "running"),
    idempotencyKey: idemKey || "",
    completedOnce: false,
    processed: 0,
    total: Math.max(0, Number(total) || 0),
    progressPct: total > 0 ? 0 : null,
    count: 0,
    error: "",
    result: null,
    enqueuedAt: now,
    createdAt: now,
    updatedAt: now
  };
  DB.jobs.unshift(job);
  if (DB.jobs.length > 60) DB.jobs.length = 60;
  JOB_RUNTIME_FLAGS.set(job.id, { cancelled: false });
  return job;
}
function serializeJob(j) {
  if (!j) return null;
  const pct = j.total > 0 ? Math.min(100, Math.round((Number(j.processed || 0) / j.total) * 100)) : null;
  return {
    id: j.id, type: j.type, status: j.status,
    idempotencyKey: j.idempotencyKey || "",
    completedOnce: !!j.completedOnce,
    processed: Number(j.processed || 0), total: Number(j.total || 0),
    progressPct: pct, count: Number(j.count || 0),
    error: j.error || "", result: j.result || null,
    enqueuedAt: j.enqueuedAt || j.createdAt,
    createdAt: j.createdAt, updatedAt: j.updatedAt
  };
}

function createQueueWorkerManager(opts = {}) {
  const minWorkers = Math.max(1, Number(opts.minWorkers ?? QUEUE_LIMITS.minWorkers) || 1);
  const maxWorkers = Math.max(minWorkers, Math.min(8, Number(opts.maxWorkers ?? QUEUE_LIMITS.maxWorkers) || 4));
  const scaleUpWaitMs = Math.max(10, Number(opts.scaleUpWaitMs ?? QUEUE_LIMITS.scaleUpWaitMs) || 60000);
  const scaleDownDelayMs = Math.max(10, Number(opts.scaleDownDelayMs ?? QUEUE_LIMITS.scaleDownDelayMs) || 30000);
  const pollIntervalMs = Math.max(10, Number(opts.pollIntervalMs ?? Math.min(1000, Math.max(25, Math.floor(Math.min(scaleUpWaitMs, scaleDownDelayMs) / 2)))));
  const nowFn = typeof opts.nowFn === "function" ? opts.nowFn : () => Date.now();
  const persistFn = typeof opts.persistFn === "function" ? opts.persistFn : () => saveDb();
  const storeList = Array.isArray(opts.jobs) ? opts.jobs : null;

  let targetWorkers = minWorkers;
  let peakWorkers = minWorkers;
  let activeWorkers = 0;
  let lastBusyAt = nowFn();
  let lastScaleDownAt = 0;
  let monitorTimer = null;
  let pumping = false;
  const handlers = new Map();
  const executedKeys = new Set();
  const scaleHistory = [];

  function getJobsList() {
    if (storeList) return storeList;
    if (!Array.isArray(DB.jobs)) DB.jobs = [];
    return DB.jobs;
  }

  function recordScale(reason, prev, next, now) {
    if (prev === next) return;
    scaleHistory.push({ ts: now, reason, from: prev, to: next });
    if (scaleHistory.length > 50) scaleHistory.shift();
    logStructured("info", "queue.workers.scaled", { reason, from: prev, to: next, maxWorkers });
  }

  function oldestQueuedWaitMs(now = nowFn()) {
    const queued = getJobsList().filter((j) => j && j.status === "queued" && handlers.has(j.id));
    if (!queued.length) return { count: 0, waitMs: 0 };
    let earliest = queued[0].enqueuedAt || queued[0].createdAt || now;
    for (const j of queued) {
      const t = j.enqueuedAt || j.createdAt || now;
      if (t < earliest) earliest = t;
    }
    return { count: queued.length, waitMs: Math.max(0, now - earliest) };
  }

  function evaluateScale(now = nowFn()) {
    const { count, waitMs } = oldestQueuedWaitMs(now);
    if (count > 0) {
      lastBusyAt = now;
      if (waitMs >= scaleUpWaitMs && targetWorkers < maxWorkers && count > activeWorkers) {
        const prev = targetWorkers;
        targetWorkers = Math.min(maxWorkers, prev + 1);
        if (targetWorkers > peakWorkers) peakWorkers = targetWorkers;
        recordScale("oldest_job_waited", prev, targetWorkers, now);
      }
      return targetWorkers;
    }
    if (activeWorkers > 0) {
      lastBusyAt = now;
      return targetWorkers;
    }
    if (targetWorkers > minWorkers) {
      const idleElapsed = now - Math.max(lastBusyAt, lastScaleDownAt);
      if (idleElapsed >= scaleDownDelayMs) {
        const prev = targetWorkers;
        targetWorkers = Math.max(minWorkers, prev - 1);
        lastScaleDownAt = now;
        recordScale("idle_step_down", prev, targetWorkers, now);
      }
    }
    return targetWorkers;
  }

  function ensureMonitor() {
    if (monitorTimer) return;
    monitorTimer = setInterval(() => {
      evaluateScale();
      pump().catch(() => {});
      const { count } = oldestQueuedWaitMs();
      if (count === 0 && activeWorkers === 0 && targetWorkers === minWorkers) {
        stop();
      }
    }, pollIntervalMs);
    if (typeof monitorTimer.unref === "function") monitorTimer.unref();
  }

  function stop() {
    if (monitorTimer) {
      clearInterval(monitorTimer);
      monitorTimer = null;
    }
  }

  async function executeSingleJob(job, handlerFn) {
    if (!job || !handlerFn) return { skipped: true };
    const idemKey = String(job.idempotencyKey || "").trim();
    if (job.completedOnce || job.status === "done" || (idemKey && executedKeys.has(idemKey))) {
      logStructured("info", "queue.job.idempotent_skip", { jobId: job.id, idempotencyKey: idemKey });
      return { skippedDuplicate: true, result: job.result || null };
    }
    const flags = JOB_RUNTIME_FLAGS.get(job.id);
    if (flags?.cancelled || job.status === "cancelled") {
      handlers.delete(job.id);
      return { cancelled: true };
    }
    job.status = "running";
    job.startedAt = nowFn();
    job.updatedAt = job.startedAt;
    try {
      const res = await handlerFn(job, flags);
      if (flags?.cancelled || job.status === "cancelled") {
        job.status = "cancelled";
      } else {
        job.status = "done";
        job.completedOnce = true;
        if (res && typeof res === "object") job.result = res;
        if (res && typeof res.count === "number") job.count = res.count;
        if (idemKey) executedKeys.add(idemKey);
      }
    } catch (e) {
      job.status = "failed";
      job.error = sanitizeDiagStr(e?.message || "Job failed");
    }
    job.updatedAt = nowFn();
    handlers.delete(job.id);
    await Promise.resolve(persistFn()).catch(() => {});
    return { status: job.status, result: job.result || null };
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      evaluateScale();
      while (activeWorkers < targetWorkers) {
        const queued = getJobsList()
          .filter((j) => j && j.status === "queued" && handlers.has(j.id))
          .sort((a, b) => (a.enqueuedAt || a.createdAt || 0) - (b.enqueuedAt || b.createdAt || 0));
        if (!queued.length) break;
        const job = queued[0];
        const fn = handlers.get(job.id);
        const flags = JOB_RUNTIME_FLAGS.get(job.id);
        if (flags?.cancelled) {
          job.status = "cancelled";
          job.updatedAt = nowFn();
          handlers.delete(job.id);
          continue;
        }
        job.status = "running";
        activeWorkers++;
        lastBusyAt = nowFn();
        executeSingleJob(job, fn)
          .finally(() => {
            activeWorkers = Math.max(0, activeWorkers - 1);
            lastBusyAt = nowFn();
            setImmediate(() => { pump().catch(() => {}); });
          });
      }
    } finally {
      pumping = false;
    }
  }

  function enqueue(type, total, handlerFn, jobOpts = {}) {
    const jobs = getJobsList();
    const idemKey = String(jobOpts.idempotencyKey || `${type}:${nowFn()}:${crypto.randomBytes(4).toString("hex")}`).trim().slice(0, 120);
    const existing = jobs.find((j) => j && j.idempotencyKey === idemKey && j.status !== "failed" && j.status !== "cancelled");
    if (existing) {
      return { job: existing, deduplicated: true };
    }
    const enqAt = Number(jobOpts.enqueuedAt) || nowFn();
    const job = storeList
      ? (() => {
          const j = {
            id: "job_" + enqAt + "_" + crypto.randomBytes(3).toString("hex"),
            type: String(type || "task"),
            status: "queued",
            idempotencyKey: idemKey,
            completedOnce: false,
            processed: 0,
            total: Math.max(0, Number(total) || 0),
            progressPct: total > 0 ? 0 : null,
            count: 0,
            error: "",
            result: null,
            enqueuedAt: enqAt,
            createdAt: enqAt,
            updatedAt: enqAt
          };
          jobs.unshift(j);
          JOB_RUNTIME_FLAGS.set(j.id, { cancelled: false });
          return j;
        })()
      : createDurableJob(type, total, { idempotencyKey: idemKey, initialStatus: "queued", enqueuedAt: enqAt });
    handlers.set(job.id, handlerFn);
    ensureMonitor();
    evaluateScale();
    setImmediate(() => { pump().catch(() => {}); });
    return { job, deduplicated: false };
  }

  function getStats() {
    const q = oldestQueuedWaitMs();
    return {
      minWorkers,
      maxWorkers,
      targetWorkers,
      activeWorkers,
      queuedCount: q.count,
      oldestWaitMs: q.waitMs,
      scaleUpWaitMs,
      scaleDownDelayMs,
      peakWorkers,
      scaleHistory: [...scaleHistory]
    };
  }

  return { enqueue, evaluateScale, pump, executeSingleJob, getStats, stop };
}

const defaultQueueManager = createQueueWorkerManager();

const PENDING_RZP_ORDERS = new Map();
function computeCheckoutBindingHash(bindingObj) {
  if (!bindingObj || typeof bindingObj !== "object") return "";
  const canonical = JSON.stringify({
    kind: String(bindingObj.kind || "order"),
    customer: String(bindingObj.customer || "").replace(/\D/g, "").slice(-10),
    orderRef: String(bindingObj.orderRef || ""),
    amount: Math.round((Number(bindingObj.amount) || 0) * 100),
    currency: String(bindingObj.currency || "INR").toUpperCase()
  });
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 32);
}
function claimIdempotencyKey(raw, bindingObj = null) {
  const k = String(raw || "").trim().slice(0, 80);
  if (!k || k.length < 8) return { key: "", ok: true, bindingHash: "" };
  const store = (DB.idempotencyKeys && typeof DB.idempotencyKeys === "object") ? DB.idempotencyKeys : (DB.idempotencyKeys = {});
  const now = Date.now();
  const keys = Object.keys(store);
  if (keys.length > 500) {
    for (const id of keys) {
      if (now - Number(store[id]?.ts || 0) > 24 * 60 * 60 * 1000) delete store[id];
    }
  }
  const bindingHash = bindingObj ? computeCheckoutBindingHash(bindingObj) : "";
  const existing = store[k];
  if (existing && now - Number(existing.ts || 0) <= 24 * 60 * 60 * 1000) {
    const conflict = !!(bindingHash && existing.bindingHash && existing.bindingHash !== bindingHash);
    return { key: k, ok: false, conflict, bindingHash, existing };
  }
  store[k] = { state: "pending", ts: now, bindingHash, token: "", orderId: "", paymentStatus: "" };
  return { key: k, ok: true, bindingHash };
}
function finishIdempotencyKey(key, ok, token = "", extra = {}) {
  if (!key) return;
  const store = (DB.idempotencyKeys && typeof DB.idempotencyKeys === "object") ? DB.idempotencyKeys : (DB.idempotencyKeys = {});
  if (ok) {
    const prev = store[key] || {};
    store[key] = {
      state: "done",
      ts: Date.now(),
      bindingHash: extra.bindingHash || prev.bindingHash || "",
      token: String(token || prev.token || ""),
      orderId: String(extra.orderId || prev.orderId || ""),
      paymentStatus: String(extra.paymentStatus || prev.paymentStatus || "")
    };
  } else {
    delete store[key];
  }
}
const AUTH_FAIL_MAP = new Map();
const BOT_SUSPICION_MAP = new Map();
const WAF_AUTOBAN_MAP = new Map();
const CROWDSEC_DECISION_CACHE = new Map();
const SECURITY_EVENTS = [];
let _lastCrowdSecWarnAt = 0;

function getSecurityConfig() {
  const raw = (DB.meta.securityCfg && typeof DB.meta.securityCfg === "object") ? DB.meta.securityCfg : {};
  return {
    wafMode: ["enforce", "challenge", "monitor"].includes(raw.wafMode) ? raw.wafMode : "enforce",
    challengeTitle: String(raw.challengeTitle || "🛡️ सुरक्षा तपासणी — मानव पडताळणी").slice(0, 120),
    challengeSubtitle: String(raw.challengeSubtitle || "असामान्य रहदारी किंवा स्वयंचलित विनंती आढळल्यामुळे पुढे जाण्यापूर्वी कृपया ही झटपट पडताळणी पूर्ण करा.").slice(0, 260),
    blockedIps: (raw.blockedIps && typeof raw.blockedIps === "object") ? raw.blockedIps : {},
    allowIps: Array.isArray(raw.allowIps) ? raw.allowIps.map(String).filter(Boolean).slice(0, 50) : []
  };
}

function recordSecurityEvent(kind, ip, detail = "", pathStr = "", action = "blocked") {
  const row = {
    ts: Date.now(),
    kind: String(kind || "waf").slice(0, 32),
    ip: String(ip || "unknown").slice(0, 64),
    action: String(action || "blocked").slice(0, 24),
    path: String(pathStr || "").slice(0, 120),
    detail: String(detail || "").slice(0, 160)
  };
  SECURITY_EVENTS.unshift(row);
  if (SECURITY_EVENTS.length > 80) SECURITY_EVENTS.length = 80;
  return row;
}

function isLocalLoopbackNoFwd(req, ip) {
  const hasFwd = !!String(req.headers?.["x-forwarded-for"] || "").trim();
  if (hasFwd) return false;
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1" || ip === "unknown";
}

function issueBotClearanceCookie(req, ip, ttlSec = 1800) {
  const exp = Date.now() + ttlSec * 1000;
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(`botok:${ip}.${exp}`).digest("base64url").slice(0, 24);
  const val = `${exp}.${sig}`;
  const isHttps = req.headers?.["x-forwarded-proto"] === "https" || !!req.socket?.encrypted;
  return `__ps_bot_ok=${encodeURIComponent(val)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ttlSec}${isHttps ? "; Secure" : ""}`;
}

function hasValidBotClearance(req, ip) {
  const cookies = parseCookies(req);
  const raw = String(cookies.__ps_bot_ok || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  const sig = parts[1];
  if (!Number.isFinite(exp) || Date.now() > exp || !sig) return false;
  const expSig = crypto.createHmac("sha256", getAuthSecret()).update(`botok:${ip}.${Math.floor(exp)}`).digest("base64url").slice(0, 24);
  return safeEqualStr(sig, expSig);
}

const WAF_PATH_PROBE_RE = /(\.\.[\\/]|%2e%2e[%2f%5c]|%00|\x00|\/(?:\.env|\.git(?:\/|$)|\.htaccess|\.htpasswd|\.aws\/|\.ssh\/|wp-login\.php|wp-admin(?:\/|$)|xmlrpc\.php|phpmyadmin|adminer|actuator\/env|etc\/passwd))/i;
const WAF_SCANNER_UA_RE = /\b(sqlmap|nikto|nessus|masscan|zgrab|dirbuster|gobuster|wpscan|acunetix|nuclei|hydra|wfuzz|havij)\b/i;
const WAF_SQLI_RE = /(\bunion\s+(?:all\s+)?select\b|\bselect\b.{1,40}\bfrom\s+information_schema\b|\bsleep\(\s*\d+\s*\)|'\s*or\s+['"]?\d+['"]?\s*=\s*['"]?\d+|\bwaitfor\s+delay\b|;\s*drop\s+table\b)/i;
const WAF_XSS_RE = /(<script\b[^>]*>|javascript:\s*[a-z_$]|on(?:error|load|click|mouseover)\s*=\s*['"]?(?:alert|confirm|prompt|eval|fetch)\s*\()/i;
const WAF_RCE_SSRF_RE = /(\$\(\s*(?:curl|wget|bash|sh|nc|python)\b|;\s*(?:cat|ls|id|uname|whoami)\s+\/|169\.254\.169\.254\/latest\/meta-data)/i;

function matchWafRulesText(txt) {
  const s = String(txt || "");
  if (!s) return null;
  if (WAF_SQLI_RE.test(s)) return { rule: "waf_sqli", detail: "SQL injection pattern" };
  if (WAF_XSS_RE.test(s)) return { rule: "waf_xss", detail: "XSS script injection pattern" };
  if (WAF_RCE_SSRF_RE.test(s)) return { rule: "waf_rce_ssrf", detail: "Command/SSRF injection pattern" };
  return null;
}

function inspectWafRequestHead(req, u) {
  const ua = String(req.headers?.["user-agent"] || "");
  if (WAF_SCANNER_UA_RE.test(ua)) {
    return { rule: "waf_scanner_ua", detail: `Scanner UA: ${ua.slice(0, 60)}` };
  }
  let decodedUrl = String(req.url || "");
  try { decodedUrl = decodeURIComponent(decodedUrl); } catch {}
  if (WAF_PATH_PROBE_RE.test(String(req.url || "")) || WAF_PATH_PROBE_RE.test(decodedUrl)) {
    return { rule: "waf_path_probe", detail: `Path probe: ${u.pathname.slice(0, 80)}` };
  }
  const qsMatch = matchWafRulesText(decodedUrl);
  if (qsMatch) return qsMatch;
  return null;
}

const WAF_SKIP_KEYS = new Set(["dataUrl", "payProofUrl", "publicKeySpki", "clientDataJSON", "authenticatorData", "password", "pin", "currentPin", "newPin", "recoveryCode", "signature"]);
function inspectWafPayload(obj, depth = 0) {
  if (!obj || depth > 4) return null;
  if (typeof obj === "string") {
    if (obj.length > 4096 || /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i.test(obj)) return null;
    return matchWafRulesText(obj);
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < Math.min(obj.length, 40); i++) {
      const m = inspectWafPayload(obj[i], depth + 1);
      if (m) return m;
    }
    return null;
  }
  if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (WAF_SKIP_KEYS.has(k)) continue;
      const m = inspectWafPayload(v, depth + 1);
      if (m) return m;
    }
  }
  return null;
}

function getCrowdSecLapiConfig() {
  const url = cleanEnvUrl(process.env.CROWDSEC_LAPI_URL || "").replace(/\/+$/, "");
  const key = String(process.env.CROWDSEC_LAPI_KEY || "").trim();
  const mode = String(process.env.CROWDSEC_MODE || "enforce").trim().toLowerCase();
  const timeoutMs = Math.max(150, Math.min(3000, Number(process.env.CROWDSEC_TIMEOUT_MS) || 600));
  const cacheTtlMs = Math.max(5000, Math.min(300000, Number(process.env.CROWDSEC_CACHE_TTL_MS) || 60000));
  return { enabled: !!(url && key), url, key, mode, timeoutMs, cacheTtlMs };
}

async function queryCrowdSecLapi(ip) {
  const cfg = getCrowdSecLapiConfig();
  if (!cfg.enabled || !ip || ip === "unknown") return null;
  const now = Date.now();
  const cached = CROWDSEC_DECISION_CACHE.get(ip);
  if (cached && now < cached.exp) return cached.decision;
  if (CROWDSEC_DECISION_CACHE.size > 1500) {
    for (const [k, v] of CROWDSEC_DECISION_CACHE.entries()) {
      if (now >= v.exp) CROWDSEC_DECISION_CACHE.delete(k);
    }
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), cfg.timeoutMs);
  if (typeof timer.unref === "function") timer.unref();
  try {
    const res = await fetch(`${cfg.url}/v1/decisions?ip=${encodeURIComponent(ip)}`, {
      method: "GET",
      headers: { "X-Api-Key": cfg.key, "Accept": "application/json" },
      signal: ac.signal
    });
    if (!res.ok) return null;
    const arr = await res.json().catch(() => null);
    const list = Array.isArray(arr) ? arr : [];
    const ban = list.find((d) => String(d?.type || "").toLowerCase() === "ban");
    const cap = list.find((d) => String(d?.type || "").toLowerCase() === "captcha");
    const picked = ban || cap || null;
    const decision = picked ? {
      type: String(picked.type).toLowerCase(),
      scenario: String(picked.scenario || "crowdsec"),
      origin: String(picked.origin || "crowdsec"),
      duration: String(picked.duration || "")
    } : null;
    CROWDSEC_DECISION_CACHE.set(ip, { exp: now + cfg.cacheTtlMs, decision });
    return decision;
  } catch (e) {
    if (now - _lastCrowdSecWarnAt > 60000) {
      _lastCrowdSecWarnAt = now;
      logStructured("warn", "security.crowdsec_lapi_unreachable", { error: sanitizeDiagStr(e?.message || "timeout") });
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function renderCustomBotChallengeHtml(req, challenge, secCfg) {
  const shop = escHtml(DB.meta.shop || SHOP_NAME || "Parth Online Seva");
  const title = escHtml(secCfg?.challengeTitle || "🛡️ सुरक्षा तपासणी — मानव पडताळणी");
  const sub = escHtml(secCfg?.challengeSubtitle || "असामान्य रहदारी आढळल्यामुळे पुढे जाण्यापूर्वी कृपया ही झटपट पडताळणी पूर्ण करा.");
  const prompt = escHtml(challenge?.prompt || "");
  const token = escHtml(challenge?.token || "");
  const nextPath = escHtml(String(req.url || "/").slice(0, 180));
  return `<!doctype html><html lang="mr"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${shop} — सुरक्षा पडताळणी</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#F1F5F9;color:#0F172A;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px}.card{background:#FFF;border:2px solid #1D4ED8;border-radius:16px;max-width:420px;width:100%;padding:22px;box-shadow:0 16px 36px rgba(15,23,42,.12)}.brand{font-size:12px;font-weight:900;color:#1D4ED8;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px}h1{font-size:19px;margin:0 0 8px;color:#0B2543}p{font-size:13px;color:#475569;margin:0 0 14px;line-height:1.45}.puz{background:#EFF6FF;border:1px solid #93C5FD;border-radius:10px;padding:12px;font-size:15px;font-weight:900;color:#1E3A8A;margin-bottom:12px}input{width:100%;box-sizing:border-box;min-height:44px;padding:10px 12px;border:1.5px solid #94A3B8;border-radius:10px;font-size:16px;margin-bottom:10px}button{width:100%;min-height:44px;border:none;border-radius:10px;background:#15803D;color:#FFF;font-size:15px;font-weight:900;cursor:pointer}.err{color:#DC2626;font-size:12.5px;font-weight:800;margin-top:8px;min-height:18px}</style></head><body><div class="card"><div class="brand">${shop}</div><h1>${title}</h1><p>${sub}</p><div class="puz">${prompt}</div><form id="f"><input type="hidden" id="tok" value="${token}"/><input type="number" inputmode="numeric" id="ans" required placeholder="उत्तर टाका..." autofocus/><button type="submit">तपासा व पुढे जा ✓</button><div id="err" class="err"></div></form></div><script>document.getElementById("f").addEventListener("submit",async function(e){e.preventDefault();var err=document.getElementById("err");err.textContent="";try{var r=await fetch("/api/bot-challenge/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({botChallengeToken:document.getElementById("tok").value,botChallengeAnswer:document.getElementById("ans").value,next:${JSON.stringify(nextPath)}})});var j=await r.json();if(j.ok){location.reload();return;}if(j.challenge){document.getElementById("tok").value=j.challenge.token;document.querySelector(".puz").textContent=j.challenge.prompt;}err.textContent=j.error||"उत्तर चुकीचे आहे — पुन्हा प्रयत्न करा.";}catch(ex){err.textContent="नेटवर्क त्रुटी — कृपया पुन्हा प्रयत्न करा.";}});</script></body></html>`;
}

function renderBlockedIpHtml(reasonText) {
  const shop = escHtml(DB.meta.shop || SHOP_NAME || "Parth Online Seva");
  const phone = escHtml(DB.meta.phone || SHOP_PHONE || "");
  return `<!doctype html><html lang="mr"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${shop} — Access Blocked</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#FEF2F2;color:#7F1D1D;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px}.card{background:#FFF;border:2px solid #EF4444;border-radius:16px;max-width:420px;width:100%;padding:22px;box-shadow:0 16px 36px rgba(127,29,29,.12)}h1{font-size:19px;margin:0 0 8px}p{font-size:13px;color:#475569;line-height:1.5}</style></head><body><div class="card"><h1>⛔ प्रवेश तात्पुरता प्रतिबंधित केला आहे</h1><p>${escHtml(reasonText || "तुमच्या नेटवर्कवरून संशयास्पद / स्वयंचलित विनंत्या आढळल्या आहेत.")}</p><p><b>${shop}</b>${phone ? ` • मदत संपर्क: ${phone}` : ""}</p></div></body></html>`;
}

async function enforceCrowdSecAndWaf(req, res, u) {
  const pathname = u.pathname;
  if (pathname === "/health" || pathname === "/api/health" || pathname === "/api/razorpay-webhook" || pathname === "/api/bot-challenge" || pathname === "/api/bot-challenge/verify") {
    return { ok: true };
  }
  const ip = getClientIp(req);
  const secCfg = getSecurityConfig();
  if (secCfg.allowIps.includes(ip)) return { ok: true };

  const wantsHtml = req.method === "GET" && /\btext\/html\b/i.test(String(req.headers?.accept || "")) && !pathname.startsWith("/api/");
  const sendBlocked = (code, msg, status = 403) => {
    if (wantsHtml) {
      const html = renderBlockedIpHtml(msg);
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(html);
      return { ok: false };
    }
    sendJson(res, status, { ok: false, code, error: msg });
    return { ok: false };
  };

  // 1. Persistent manual IP bans + local auto-bans
  const now = Date.now();
  const manBan = secCfg.blockedIps[ip];
  if (manBan && (!manBan.until || now < Number(manBan.until))) {
    recordSecurityEvent("manual_ban", ip, manBan.reason || "Admin IP Ban", pathname, "blocked");
    return sendBlocked("IP_BANNED", "तुमचा IP पत्ता सुरक्षा कारणास्तव ब्लॉक केला आहे.");
  }
  const autoBan = WAF_AUTOBAN_MAP.get(ip);
  if (autoBan) {
    if (now < autoBan.until) {
      recordSecurityEvent("waf_autoban", ip, autoBan.reason || "WAF Auto-Ban", pathname, "blocked");
      return sendBlocked("WAF_BLOCKED", "संशयास्पद विनंत्यांमुळे प्रवेश तात्पुरता ब्लॉक केला आहे.");
    }
    WAF_AUTOBAN_MAP.delete(ip);
  }

  // 2. WAF / AppSec request head & probe inspection
  const wafHit = inspectWafRequestHead(req, u);
  if (wafHit) {
    if (secCfg.wafMode === "monitor") {
      recordSecurityEvent(wafHit.rule, ip, wafHit.detail, pathname, "monitored");
      logStructured("warn", "security.waf_monitor", { rule: wafHit.rule, path: pathname }, req);
    } else if (secCfg.wafMode === "challenge") {
      addBotSuspicion(ip, 4, wafHit.rule);
      recordSecurityEvent(wafHit.rule, ip, wafHit.detail, pathname, "challenged");
      logStructured("warn", "security.waf_challenged", { rule: wafHit.rule, path: pathname }, req);
    } else {
      recordSecurityEvent(wafHit.rule, ip, wafHit.detail, pathname, "blocked");
      logStructured("warn", "security.waf_blocked", { rule: wafHit.rule, path: pathname }, req);
      if (!isLocalLoopbackNoFwd(req, ip)) {
        WAF_AUTOBAN_MAP.set(ip, { until: now + 15 * 60 * 1000, reason: wafHit.detail });
      }
      return sendBlocked("WAF_BLOCKED", "असुरक्षित किंवा अनधिकृत विनंती नाकारली आहे.");
    }
  }

  // 3. Optional CrowdSec LAPI Bouncer check
  const csCfg = getCrowdSecLapiConfig();
  if (csCfg.enabled) {
    const csDec = await queryCrowdSecLapi(ip);
    if (csDec) {
      if (csCfg.mode === "monitor") {
        recordSecurityEvent("crowdsec_" + csDec.type, ip, csDec.scenario, pathname, "monitored");
      } else if (csDec.type === "ban") {
        recordSecurityEvent("crowdsec_ban", ip, csDec.scenario, pathname, "blocked");
        logStructured("warn", "security.crowdsec_banned", { scenario: csDec.scenario, origin: csDec.origin }, req);
        return sendBlocked("CROWDSEC_IP_BANNED", "CrowdSec सुरक्षा धोरणानुसार हा IP ब्लॉक केला आहे.");
      } else if (csDec.type === "captcha" && !hasValidBotClearance(req, ip)) {
        addBotSuspicion(ip, 4, "crowdsec_captcha");
        recordSecurityEvent("crowdsec_captcha", ip, csDec.scenario, pathname, "challenged");
      }
    }
  }

  // 4. Customizable HTML Bot Challenge Page for flagged browsers requesting HTML pages
  if (wantsHtml && !hasValidBotClearance(req, ip)) {
    const cur = BOT_SUSPICION_MAP.get(ip);
    if (cur && now <= cur.resetAt && cur.score >= 4) {
      const challenge = issueBotPuzzle();
      recordSecurityEvent("bot_html_challenge", ip, (cur.reasons || []).join(","), pathname, "challenged");
      const html = renderCustomBotChallengeHtml(req, challenge, secCfg);
      res.writeHead(403, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(html);
      return { ok: false };
    }
  }
  return { ok: true };
}

function getClientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return fwd || String(req.socket?.remoteAddress || "unknown");
}
function issueBotPuzzle(ttlSec = 180) {
  const a = 3 + Math.floor(Math.random() * 14);
  const b = 2 + Math.floor(Math.random() * 9);
  const ans = String(a + b);
  const exp = Date.now() + ttlSec * 1000;
  const nonce = crypto.randomBytes(6).toString("hex");
  const msg = `${ans}.${exp}.${nonce}`;
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(`botpuz:${msg}`).digest("base64url").slice(0, 24);
  return {
    type: "math_puzzle",
    prompt: `मानवी पडताळणी (कोडे सोडवा): ${a} + ${b} = ?`,
    ttlSec,
    token: `${exp}.${nonce}.${sig}`
  };
}
function verifyBotPuzzle(token, answer) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  const ansClean = String(answer ?? "").trim();
  if (!Number.isFinite(exp) || Date.now() > exp || !nonce || !sig || !ansClean) return false;
  const expSig = crypto.createHmac("sha256", getAuthSecret()).update(`botpuz:${ansClean}.${Math.floor(exp)}.${nonce}`).digest("base64url").slice(0, 24);
  return safeEqualStr(sig, expSig);
}
function addBotSuspicion(ip, pts, reason = "") {
  const k = String(ip || "unknown");
  const now = Date.now();
  const cur = BOT_SUSPICION_MAP.get(k);
  const row = (!cur || now > cur.resetAt) ? { score: 0, reasons: [], resetAt: now + 10 * 60 * 1000 } : cur;
  row.score += pts;
  if (reason && !row.reasons.includes(reason)) row.reasons.push(reason);
  BOT_SUSPICION_MAP.set(k, row);
  return row;
}
function checkBotShield(req, rawBody, scope = "form") {
  const ip = getClientIp(req);
  const body = (rawBody && typeof rawBody === "object") ? rawBody : {};
  // Layer 2a: Quiet honeypot trap — real browser users never fill hidden trap fields
  const hpVal = body._hp ?? body.hpWebsite ?? body.website_url ?? "";
  if (String(hpVal).trim()) {
    addBotSuspicion(ip, 4, "honeypot_filled");
    logStructured("warn", "security.bot_honeypot_triggered", { scope }, req);
    return { ok: false, status: 403, code: "BOT_DETECTED", error: "स्वयंचलित बॉट विनंती नाकारली आहे." };
  }
  // If user answered a Layer 3 puzzle, verify it first
  if (body.botChallengeToken || body.botChallengeAnswer != null) {
    if (verifyBotPuzzle(body.botChallengeToken, body.botChallengeAnswer)) {
      BOT_SUSPICION_MAP.delete(ip);
      return { ok: true, puzzleSolved: true };
    }
    const nextPuzzle = issueBotPuzzle();
    return { ok: false, status: 403, code: "BOT_CHALLENGE_REQUIRED", challenge: nextPuzzle, error: "कोड्याचे उत्तर चुकले — कृपया पुन्हा सोडवा." };
  }
  // Layer 2b: Quiet form-fill dwell-time check (inhuman <350ms submission adds risk)
  const loadedAt = Number(body._formLoadedAt || 0);
  if (loadedAt > 0 && (Date.now() - loadedAt) < 350) {
    const r = addBotSuspicion(ip, 2, "too_fast_submit");
    if (r.score < 4) {
      logStructured("info", "security.bot_quiet_signal", { scope, score: r.score, reason: "too_fast_submit" }, req);
    }
  }
  // Layer 3: Show puzzle ONLY last, when cumulative quiet/rate risk exceeds threshold
  const cur = BOT_SUSPICION_MAP.get(ip);
  if (cur && Date.now() <= cur.resetAt && cur.score >= 4) {
    const puzzle = issueBotPuzzle();
    logStructured("warn", "security.bot_challenge_issued", { scope, score: cur.score }, req);
    return { ok: false, status: 403, code: "BOT_CHALLENGE_REQUIRED", challenge: puzzle, error: "असामान्य वेग आढळला — पुढे जाण्यासाठी कृपया खालील सोपे कोडे सोडवा." };
  }
  return { ok: true, quietScore: cur?.score || 0 };
}
function checkAuthRateLimit(key, maxAttempts = 6) {
  const now = Date.now();
  const row = AUTH_FAIL_MAP.get(key);
  if (!row) return { ok: true };
  if (now > row.resetAt) {
    AUTH_FAIL_MAP.delete(key);
    return { ok: true };
  }
  if (row.count >= maxAttempts) {
    const retryAfterSec = Math.max(1, Math.ceil((row.resetAt - now) / 1000));
    const mins = Math.max(1, Math.ceil(retryAfterSec / 60));
    return { ok: false, mins, retryAfterSec };
  }
  return { ok: true };
}
function recordAuthFail(key, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  if (AUTH_FAIL_MAP.size > 500) {
    for (const [k, v] of AUTH_FAIL_MAP.entries()) {
      if (now > v.resetAt) AUTH_FAIL_MAP.delete(k);
    }
  }
  const cur = AUTH_FAIL_MAP.get(key);
  if (!cur || now > cur.resetAt) {
    AUTH_FAIL_MAP.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    cur.count++;
  }
}
function clearAuthFail(key) {
  AUTH_FAIL_MAP.delete(key);
}
const ROUTE_RL_MAP = new Map();
function hitRateBucket(key, limit, windowMs) {
  const now = Date.now();
  if (ROUTE_RL_MAP.size > 2000) {
    for (const [k, v] of ROUTE_RL_MAP.entries()) {
      if (now > v.resetAt) ROUTE_RL_MAP.delete(k);
    }
  }
  let row = ROUTE_RL_MAP.get(key);
  if (!row || now > row.resetAt) {
    row = { count: 1, resetAt: now + windowMs };
    ROUTE_RL_MAP.set(key, row);
    return { ok: true, remaining: Math.max(0, limit - 1), retryAfterSec: Math.ceil(windowMs / 1000), limit };
  }
  row.count++;
  const retryAfterSec = Math.max(1, Math.ceil((row.resetAt - now) / 1000));
  if (row.count > limit) {
    return { ok: false, remaining: 0, retryAfterSec, limit };
  }
  return { ok: true, remaining: Math.max(0, limit - row.count), retryAfterSec, limit };
}
function extractRateUserKey(req, pathname) {
  const bearer = extractBearerToken(req);
  if (bearer) {
    const v = verifyAuthAccessToken(bearer);
    if (v.ok && v.payload?.role && v.payload?.sub) return `${v.payload.role}:${v.payload.sub}`;
  }
  if (req.headers["x-shop-pin"]) return "admin:pin";
  const uq = String(req.url || "");
  const mMob = uq.match(/[?&](?:mobile|q)=([^&]+)/i);
  if (mMob && mMob[1]) return `cust:${decodeURIComponent(mMob[1]).replace(/\D/g, "").slice(-10) || decodeURIComponent(mMob[1]).slice(0, 16)}`;
  if (/^\/api\/agent\//.test(pathname)) return "agent:anon";
  return "";
}
function consumeRouteRateLimit(req, pathname) {
  if (!pathname.startsWith("/api/") || pathname === "/api/health" || pathname === "/api/razorpay-webhook") {
    return { ok: true };
  }
  const windowMs = Math.max(1000, Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000);
  const authSet = new Set(["/api/admin/session", "/api/admin/session/refresh", "/api/agent/login", "/api/agent/session/refresh", "/api/track/set-pin", "/api/vault", "/api/track/submit-otp", "/api/deep-link/resolve"]);
  const writeSet = new Set(["/api/submit-order", "/api/create-razorpay-order", "/api/pay-due", "/api/leads/callback", "/api/feedback", "/api/parse-aadhaar-qr", "/api/resubmit-order", "/api/track/request-edit", "/api/track/correction-ticket"]);
  let tier = "api";
  let limit = Math.max(1, Number(process.env.RATE_LIMIT_API_MAX) || 120);
  if (authSet.has(pathname)) {
    tier = "auth";
    limit = Math.max(1, Number(process.env.RATE_LIMIT_AUTH_MAX) || 12);
  } else if (writeSet.has(pathname)) {
    tier = "write";
    limit = Math.max(1, Number(process.env.RATE_LIMIT_WRITE_MAX) || 25);
  }
  const ip = getClientIp(req);
  const ipHit = hitRateBucket(`ip:${ip}:${tier}`, limit, windowMs);
  if (!ipHit.ok) return ipHit;
  const userKey = extractRateUserKey(req, pathname);
  if (userKey) {
    const usrHit = hitRateBucket(`usr:${userKey}:${tier}`, limit, windowMs);
    if (!usrHit.ok) return usrHit;
  }
  return ipHit;
}
function safeEqualStr(a, b) {
  const ha = crypto.createHash("sha256").update(String(a ?? "")).digest();
  const hb = crypto.createHash("sha256").update(String(b ?? "")).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function genWebToken() {
  for (let i = 0; i < 10; i++) {
    const tok = "WEB-" + crypto.randomBytes(3).toString("hex").toUpperCase();
    if (!ORDERS.some((o) => String(o.token || "").toUpperCase() === tok)) return tok;
  }
  return "WEB-" + Date.now().toString(36).slice(-6).toUpperCase();
}
function maskTrackDetails(det) {
  if (!det || typeof det !== "object") return {};
  const out = { ...det };
  const aad = String(out.aadhaarNo || "").replace(/\D/g, "");
  if (aad.length >= 8) out.aadhaarNo = "XXXX-XXXX-" + aad.slice(-4);
  const acc = String(out.bankAccNo || "").trim();
  if (acc.length >= 6) out.bankAccNo = "XXXX" + acc.slice(-4);
  return out;
}
function getAuthSecret() {
  const envSec = String(process.env.AUTH_SECRET || process.env.SESSION_SECRET || "").trim();
  if (envSec) return envSec;
  if (!DB.authSecret) DB.authSecret = crypto.randomBytes(32).toString("hex");
  return DB.authSecret;
}
function getAccessTtlMs() {
  return Math.max(200, Number(process.env.ACCESS_TOKEN_TTL_MS) || 15 * 60 * 1000);
}
function getRefreshTtlMs() {
  return Math.max(500, Number(process.env.REFRESH_TOKEN_TTL_MS) || 7 * 24 * 60 * 60 * 1000);
}
const ARGON2_M = 19456;
const ARGON2_T = 2;
const ARGON2_P = 1;
const ARGON2_LEN = 32;
function hashSecretPin(plain) {
  const msg = String(plain ?? "");
  const salt = crypto.randomBytes(16);
  if (typeof crypto.argon2Sync === "function") {
    const tag = crypto.argon2Sync("argon2id", {
      message: msg,
      nonce: salt,
      parallelism: ARGON2_P,
      tagLength: ARGON2_LEN,
      memory: ARGON2_M,
      passes: ARGON2_T
    });
    return `$argon2id$v=19$m=${ARGON2_M},t=${ARGON2_T},p=${ARGON2_P}$${salt.toString("base64")}$${tag.toString("base64")}`;
  }
  const derived = crypto.scryptSync(msg, salt, 32, { N: 16384, r: 8, p: 1 });
  return `$scrypt$N=16384,r=8,p=1$${salt.toString("base64")}$${derived.toString("base64")}`;
}
function verifySecretPin(stored, candidate) {
  const s = String(stored ?? "");
  const c = String(candidate ?? "");
  if (!s || !c) return { ok: false, needsUpgrade: false };
  if (s.startsWith("$argon2id$")) {
    const parts = s.split("$");
    if (parts.length !== 6) return { ok: false, needsUpgrade: false };
    const params = {};
    parts[3].split(",").forEach((kv) => {
      const [k, v] = kv.split("=");
      if (k && v) params[k] = Number(v);
    });
    const mem = Number(params.m);
    const passes = Number(params.t);
    const par = Number(params.p);
    if (!Number.isFinite(mem) || !Number.isFinite(passes) || !Number.isFinite(par) || typeof crypto.argon2Sync !== "function") {
      return { ok: false, needsUpgrade: false };
    }
    const salt = Buffer.from(parts[4], "base64");
    const expected = Buffer.from(parts[5], "base64");
    if (!salt.length || !expected.length) return { ok: false, needsUpgrade: false };
    const actual = crypto.argon2Sync("argon2id", {
      message: c,
      nonce: salt,
      parallelism: par,
      tagLength: expected.length,
      memory: mem,
      passes
    });
    const ok = actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    return { ok, needsUpgrade: ok && (mem < ARGON2_M || passes < ARGON2_T) };
  }
  if (s.startsWith("$scrypt$")) {
    const parts = s.split("$");
    if (parts.length !== 5) return { ok: false, needsUpgrade: false };
    const salt = Buffer.from(parts[3], "base64");
    const expected = Buffer.from(parts[4], "base64");
    if (!salt.length || !expected.length) return { ok: false, needsUpgrade: false };
    const actual = crypto.scryptSync(c, salt, expected.length, { N: 16384, r: 8, p: 1 });
    const ok = actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    return { ok, needsUpgrade: ok && typeof crypto.argon2Sync === "function" };
  }
  const ok = safeEqualStr(s, c);
  return { ok, needsUpgrade: ok };
}
function getAgentSecret(ag) {
  return ag ? String(ag.pinHash || ag.pin || "") : "";
}
function sanitizeAgentPublic(ag) {
  if (!ag || typeof ag !== "object") return null;
  return {
    code: ag.code,
    name: ag.name,
    mobile: ag.mobile || "",
    commissionPct: Number(ag.commissionPct) || 10,
    pinSet: !!(ag.pinHash || ag.pin)
  };
}
function verifyAgentPinAndUpgrade(ag, candidate) {
  if (!ag) return { ok: false, upgraded: false };
  const vr = verifySecretPin(getAgentSecret(ag), candidate);
  if (!vr.ok) return { ok: false, upgraded: false };
  if (vr.needsUpgrade || ag.pin) {
    ag.pinHash = hashSecretPin(candidate);
    delete ag.pin;
    return { ok: true, upgraded: true };
  }
  return { ok: true, upgraded: false };
}
function verifyTrackPinAndUpgrade(mob10, candidate) {
  const saved = (mob10 && mob10.length === 10 && DB.trackPins) ? String(DB.trackPins[mob10] || "") : "";
  if (!saved) return { ok: true, hasPin: false, upgraded: false };
  const vr = verifySecretPin(saved, candidate);
  if (!vr.ok) return { ok: false, hasPin: true, upgraded: false };
  if (vr.needsUpgrade) {
    DB.trackPins[mob10] = hashSecretPin(candidate);
    return { ok: true, hasPin: true, upgraded: true };
  }
  return { ok: true, hasPin: true, upgraded: false };
}
function verifyShopSecret(candidate) {
  return verifySecretPin(SHOP_SECRET_REF, candidate).ok;
}
function pinDigest(pin) {
  return crypto.createHash("sha256").update(String(pin ?? "")).digest("hex").slice(0, 16);
}
function b64uEnc(bufOrStr) {
  return Buffer.from(bufOrStr).toString("base64url");
}
function b64uDec(str) {
  return Buffer.from(String(str || ""), "base64url").toString("utf8");
}
function signAuthAccessToken(role, sub, pinVer) {
  const now = Date.now();
  const ttl = getAccessTtlMs();
  const payload = { typ: "access", role, sub, pinVer, iat: now, exp: now + ttl, jti: crypto.randomBytes(8).toString("hex") };
  const bodyB64 = b64uEnc(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(bodyB64).digest("base64url");
  return { token: `${bodyB64}.${sig}`, expiresIn: Math.ceil(ttl / 1000), exp: payload.exp };
}
function verifyAuthAccessToken(rawTok) {
  const parts = String(rawTok || "").trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, code: "UNAUTHENTICATED" };
  const expSig = crypto.createHmac("sha256", getAuthSecret()).update(parts[0]).digest("base64url");
  if (!safeEqualStr(expSig, parts[1])) return { ok: false, code: "UNAUTHENTICATED" };
  let payload = null;
  try { payload = JSON.parse(b64uDec(parts[0])); } catch {}
  if (!payload || payload.typ !== "access" || !payload.role || !payload.sub) return { ok: false, code: "UNAUTHENTICATED" };
  if (Date.now() > Number(payload.exp || 0)) return { ok: false, expired: true, code: "TOKEN_EXPIRED", payload };
  const liveVer = payload.role === "admin"
    ? pinDigest(SHOP_SECRET_REF)
    : (() => {
        const ag = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === String(payload.sub || "").toUpperCase());
        return ag ? pinDigest(getAgentSecret(ag)) : "";
      })();
  if (!liveVer || !safeEqualStr(liveVer, payload.pinVer || "")) return { ok: false, code: "SESSION_REVOKED" };
  return { ok: true, payload };
}
function parseCookies(req) {
  const raw = String(req.headers?.cookie || "");
  const out = {};
  if (!raw) return out;
  raw.split(";").forEach((part) => {
    const eq = part.indexOf("=");
    if (eq <= 0) return;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  });
  return out;
}
function buildRefreshCookie(req, name, val, maxAgeSec) {
  const isHttps = String(req.headers?.["x-forwarded-proto"] || "").toLowerCase() === "https" || !!req.socket?.encrypted;
  const parts = [`${name}=${encodeURIComponent(val || "")}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}
function issueWebAuthnChallenge(kind, role, subject) {
  const challenge = crypto.randomBytes(24).toString("base64url");
  const exp = Date.now() + 3 * 60 * 1000;
  const raw = `${kind}|${role}|${subject}|${challenge}|${exp}`;
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(`pk:${raw}`).digest("base64url").slice(0, 24);
  return { challenge, challengeToken: `${raw}|${sig}` };
}
function verifyWebAuthnChallenge(token, expectedKind, expectedRole, expectedSubject, gotChallenge) {
  const parts = String(token || "").split("|");
  if (parts.length !== 6) return false;
  const [kind, role, subject, challenge, expStr, sig] = parts;
  const exp = Number(expStr);
  if (kind !== expectedKind || role !== expectedRole || subject !== expectedSubject) return false;
  if (!challenge || challenge !== gotChallenge || !Number.isFinite(exp) || Date.now() > exp) return false;
  const raw = `${kind}|${role}|${subject}|${challenge}|${expStr}`;
  const expSig = crypto.createHmac("sha256", getAuthSecret()).update(`pk:${raw}`).digest("base64url").slice(0, 24);
  return safeEqualStr(sig, expSig);
}
function normalizeWebAuthnOriginAndRp(req) {
  const hostHdr = String(req.headers.host || "localhost").trim();
  const originHdr = String(req.headers.origin || "").trim();
  let rpId = hostHdr.split(":")[0] || "localhost";
  let expectedOrigin = "";
  if (originHdr) {
    try {
      const ou = new URL(originHdr);
      rpId = ou.hostname || rpId;
      expectedOrigin = ou.origin;
    } catch {}
  }
  return { rpId, expectedOrigin };
}
function generatePasskeyRecoveryCodes(subjectKey, count = 6) {
  if (!DB.passkeyRecoveryCodes || typeof DB.passkeyRecoveryCodes !== "object") DB.passkeyRecoveryCodes = {};
  const plainCodes = [];
  const hashedList = [];
  for (let i = 0; i < count; i++) {
    const code = `${crypto.randomBytes(2).toString("hex").toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    plainCodes.push(code);
    hashedList.push({ hash: hashSecretPin(code), used: false, ts: Date.now() });
  }
  DB.passkeyRecoveryCodes[subjectKey] = hashedList;
  return plainCodes;
}
function verifyAndConsumeRecoveryCode(subjectKey, rawCode) {
  const clean = String(rawCode || "").trim().toUpperCase();
  if (!clean || !DB.passkeyRecoveryCodes || !Array.isArray(DB.passkeyRecoveryCodes[subjectKey])) return false;
  const list = DB.passkeyRecoveryCodes[subjectKey];
  for (const item of list) {
    if (!item || item.used || !item.hash) continue;
    if (verifySecretPin(item.hash, clean).ok) {
      item.used = true;
      item.usedAt = Date.now();
      return true;
    }
  }
  return false;
}
function verifyWebAuthnAssertionSig(spkiB64, authDataBuf, clientDataBuf, sigBuf) {
  const keyDer = Buffer.from(spkiB64, "base64");
  const keyObj = crypto.createPublicKey({ key: keyDer, format: "der", type: "spki" });
  const clientHash = crypto.createHash("sha256").update(clientDataBuf).digest();
  const signedBytes = Buffer.concat([authDataBuf, clientHash]);
  return crypto.verify("sha256", signedBytes, keyObj, sigBuf);
}

function createRefreshSession(role, sub, pinVer) {
  if (!DB.refreshSessions || typeof DB.refreshSessions !== "object") DB.refreshSessions = {};
  const now = Date.now();
  if (Object.keys(DB.refreshSessions).length > 300) {
    for (const [k, v] of Object.entries(DB.refreshSessions)) {
      if (!v || v.revoked || now > Number(v.exp || 0)) delete DB.refreshSessions[k];
    }
  }
  const familyId = crypto.randomBytes(10).toString("hex");
  const secret = crypto.randomBytes(24).toString("base64url");
  const hash = crypto.createHash("sha256").update(secret).digest("hex");
  const ttl = getRefreshTtlMs();
  DB.refreshSessions[familyId] = { role, sub, pinVer, curHash: hash, prevHashes: [], exp: now + ttl, revoked: false, ts: now };
  return { cookieVal: `${familyId}.${secret}`, maxAgeSec: Math.ceil(ttl / 1000), familyId };
}
function rotateRefreshSession(rawCookieVal, expectedRole) {
  const [familyId, secret] = String(rawCookieVal || "").split(".");
  const rec = (familyId && DB.refreshSessions && typeof DB.refreshSessions === "object") ? DB.refreshSessions[familyId] : null;
  if (!rec || !secret) return { ok: false, code: "UNAUTHENTICATED" };
  if (rec.revoked || rec.role !== expectedRole || Date.now() > Number(rec.exp || 0)) {
    return { ok: false, code: rec.revoked ? "REFRESH_REVOKED" : "SESSION_EXPIRED" };
  }
  const liveVer = rec.role === "admin"
    ? pinDigest(SHOP_SECRET_REF)
    : (() => {
        const ag = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === String(rec.sub || "").toUpperCase());
        return ag ? pinDigest(getAgentSecret(ag)) : "";
      })();
  if (!liveVer || !safeEqualStr(liveVer, rec.pinVer || "")) {
    rec.revoked = true;
    return { ok: false, code: "SESSION_REVOKED" };
  }
  const hash = crypto.createHash("sha256").update(secret).digest("hex");
  if (!safeEqualStr(rec.curHash, hash)) {
    if (Array.isArray(rec.prevHashes) && rec.prevHashes.some((ph) => safeEqualStr(ph, hash))) {
      // Refresh token reuse detected -> revoke entire token family!
      rec.revoked = true;
      return { ok: false, code: "REFRESH_REUSED" };
    }
    return { ok: false, code: "UNAUTHENTICATED" };
  }
  const nextSecret = crypto.randomBytes(24).toString("base64url");
  const nextHash = crypto.createHash("sha256").update(nextSecret).digest("hex");
  rec.prevHashes = [rec.curHash, ...(Array.isArray(rec.prevHashes) ? rec.prevHashes : [])].slice(0, 3);
  rec.curHash = nextHash;
  const ttl = getRefreshTtlMs();
  rec.exp = Date.now() + ttl;
  return { ok: true, role: rec.role, sub: rec.sub, pinVer: liveVer, cookieVal: `${familyId}.${nextSecret}`, maxAgeSec: Math.ceil(ttl / 1000) };
}
function revokeRefreshSession(rawCookieVal) {
  const [familyId] = String(rawCookieVal || "").split(".");
  if (familyId && DB.refreshSessions && DB.refreshSessions[familyId]) {
    DB.refreshSessions[familyId].revoked = true;
  }
}
function extractBearerToken(req) {
  const h = String(req.headers?.authorization || "").trim();
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : "";
}
function getMediaUrlTtlMs() {
  return Math.max(150, Number(process.env.MEDIA_URL_TTL_MS) || 10 * 60 * 1000);
}
function signMediaUrl(ordId, kind, role, sub) {
  const exp = Date.now() + getMediaUrlTtlMs();
  const payload = `${String(ordId)}|${String(kind)}|${String(role)}|${String(sub)}|${exp}`;
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(payload).digest("base64url");
  return `/api/order-result?id=${encodeURIComponent(ordId)}&kind=${encodeURIComponent(kind)}&role=${encodeURIComponent(role)}&sub=${encodeURIComponent(sub)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
}
function verifyMediaSignature(ordId, kind, role, sub, expStr, sig) {
  const exp = Number(expStr || 0);
  if (!sig || !role || !sub || !Number.isFinite(exp) || exp <= 0) return { ok: false, code: "INVALID_SIGNATURE" };
  const payload = `${String(ordId)}|${String(kind)}|${String(role)}|${String(sub)}|${exp}`;
  const expSig = crypto.createHmac("sha256", getAuthSecret()).update(payload).digest("base64url");
  if (!safeEqualStr(expSig, String(sig))) return { ok: false, code: "INVALID_SIGNATURE" };
  if (Date.now() > exp) return { ok: false, expired: true, code: "SIGNED_URL_EXPIRED" };
  return { ok: true };
}
function buildSignedOrderMediaUrls(ord, role, sub) {
  if (!ord) return {};
  return {
    ready: (ord.readyFile && ord.readyFile.dataUrl && isFileSafeToServe(ord.readyFile) && !(Number(ord.dueAmt) > 0)) ? signMediaUrl(ord.id, "ready", role, sub) : "",
    proof: (ord.submissionProof && ord.submissionProof.dataUrl && isFileSafeToServe(ord.submissionProof)) ? signMediaUrl(ord.id, "proof", role, sub) : "",
    challan: (ord.govtChallan && ord.govtChallan.dataUrl && isFileSafeToServe(ord.govtChallan)) ? signMediaUrl(ord.id, "challan", role, sub) : ""
  };
}
function requireShopPin(req, res) {
  const bearer = extractBearerToken(req);
  if (bearer) {
    const v = verifyAuthAccessToken(bearer);
    if (v.ok) {
      if (v.payload.role !== "admin") {
        sendJson(res, 403, { ok: false, code: "FORBIDDEN", error: "ही कृती फक्त Admin साठी आहे (Forbidden)." });
        return false;
      }
      req.auth = v.payload;
      return true;
    }
    sendJson(res, 401, { ok: false, code: v.code || "UNAUTHENTICATED", error: v.expired ? "Admin सत्र संपले — कृपया पुन्हा लॉगिन करा." : "अवैध Admin टोकन — पुन्हा लॉगिन करा." });
    return false;
  }
  const rlKey = `pin:${getClientIp(req)}`;
  const rl = checkAuthRateLimit(rlKey, 6);
  if (!rl.ok) {
    sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: rl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा PIN टाकला आहे. कृपया ${rl.mins} मिनिटांनी पुन्हा प्रयत्न करा.` });
    return false;
  }
  const given = String(req.headers["x-shop-pin"] || "");
  if (!given || !verifyShopSecret(given)) {
    if (given) recordAuthFail(rlKey);
    sendJson(res, 401, { ok: false, code: given ? "INVALID_PIN" : "UNAUTHENTICATED", error: "अवैध Shop Sync PIN!" });
    return false;
  }
  clearAuthFail(rlKey);
  return true;
}

function readJsonBody(req, maxBytes = 22 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let rejected = false;
    req.on("data", (c) => {
      if (rejected) return;
      total += c.length;
      if (total > maxBytes) {
        rejected = true;
        try { req.pause(); } catch {}
        return reject(Object.assign(new Error("Payload too large"), { statusCode: 413, code: "PAYLOAD_TOO_LARGE" }));
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (rejected) return;
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return reject(Object.assign(new Error("JSON object expected"), { statusCode: 400, code: "BAD_JSON" }));
        }
        const secCfg = getSecurityConfig();
        const ip = getClientIp(req);
        if (!secCfg.allowIps.includes(ip)) {
          const payloadHit = inspectWafPayload(parsed);
          if (payloadHit) {
            const pUrl = String(req.url || "").split("?")[0].slice(0, 100);
            if (secCfg.wafMode === "monitor") {
              recordSecurityEvent(payloadHit.rule, ip, payloadHit.detail, pUrl, "monitored");
            } else if (secCfg.wafMode === "challenge") {
              addBotSuspicion(ip, 4, payloadHit.rule);
              recordSecurityEvent(payloadHit.rule, ip, payloadHit.detail, pUrl, "challenged");
            } else {
              recordSecurityEvent(payloadHit.rule, ip, payloadHit.detail, pUrl, "blocked");
              logStructured("warn", "security.waf_payload_blocked", { rule: payloadHit.rule, path: pUrl }, req);
              if (!isLocalLoopbackNoFwd(req, ip)) {
                WAF_AUTOBAN_MAP.set(ip, { until: Date.now() + 15 * 60 * 1000, reason: payloadHit.detail });
              }
              return reject(Object.assign(new Error("असुरक्षित इनपुट पॅटर्न आढळल्यामुळे विनंती नाकारली आहे."), { statusCode: 403, code: "WAF_BLOCKED" }));
            }
          }
        }
        resolve(parsed);
      } catch (e) {
        reject(Object.assign(new Error("Malformed JSON body"), { statusCode: 400, code: "BAD_JSON" }));
      }
    });
    req.on("error", (err) => {
      if (!rejected) reject(Object.assign(err || new Error("Request read error"), { statusCode: 400, code: "READ_ERROR" }));
    });
  });
}

function getRzpCreds() {
  const id = String(DB.meta.razorpayKeyId || RZP_ID || "").trim();
  const secret = String(DB.meta.razorpayKeySecret || RZP_SECRET || "").trim();
  return { id, secret, enabled: !!(id && secret) };
}

function rzpRequest(method, apiPath, payloadObj, extraHeaders = {}, timeoutMs = Number(process.env.RAZORPAY_TIMEOUT_MS) || 10000) {
  return withTraceSpan("razorpay.api", "CLIENT", { "peer.service": "razorpay", "http.method": method, "url.path": apiPath }, () => new Promise((resolve, reject) => {
    const cleanExtra = { ...(extraHeaders || {}) };
    const bypassDeadline = !!cleanExtra._bypassRequestDeadline;
    delete cleanExtra._bypassRequestDeadline;
    const sig = bypassDeadline ? null : getRequestAbortSignal();
    if (sig?.aborted) {
      return reject(Object.assign(new Error("Request aborted before Razorpay call"), { isTimeout: true, aborted: true, code: "REQUEST_DEADLINE_EXCEEDED" }));
    }
    const effTimeout = bypassDeadline ? Math.max(100, Number(timeoutMs) || 1500) : getRemainingDeadlineMs(timeoutMs);
    if (effTimeout <= 0) {
      return reject(Object.assign(new Error("Request deadline exceeded"), { isTimeout: true, code: "REQUEST_DEADLINE_EXCEEDED" }));
    }
    const rzp = getRzpCreds();
    const data = payloadObj ? JSON.stringify(payloadObj) : "";
    const auth = Buffer.from(`${rzp.id}:${rzp.secret}`).toString("base64");
    const baseStr = String(process.env.RAZORPAY_API_BASE || "").trim();
    let reqLib = https;
    let hostname = "api.razorpay.com";
    let port;
    let basePrefix = "";
    if (baseStr) {
      try {
        const bu = new URL(baseStr);
        reqLib = bu.protocol === "http:" ? http : https;
        hostname = bu.hostname;
        port = bu.port ? Number(bu.port) : undefined;
        basePrefix = bu.pathname.replace(/\/+$/, "");
      } catch {}
    }
    let settled = false;
    const doneResolve = (v) => { if (!settled) { settled = true; if (sig) sig.removeEventListener("abort", onAbort); resolve(v); } };
    const doneReject = (e) => { if (!settled) { settled = true; if (sig) sig.removeEventListener("abort", onAbort); reject(e); } };
    const req = reqLib.request({
      hostname,
      ...(port ? { port } : {}),
      path: basePrefix + apiPath,
      method,
      timeout: effTimeout,
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
        ...getTraceHeaders(),
        ...(data ? { "Content-Length": Buffer.byteLength(data) } : {}),
        ...cleanExtra
      }
    }, (r) => {
      const b = [];
      r.on("data", (d) => b.push(d));
      r.on("end", () => {
        const raw = Buffer.concat(b).toString("utf8") || "{}";
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") parsed._httpStatus = r.statusCode || 200;
          doneResolve(parsed);
        } catch (e) {
          doneReject(Object.assign(new Error("Malformed provider response (HTTP " + (r.statusCode || 0) + ")"), { status: r.statusCode || 0 }));
        }
      });
    });
    const onAbort = () => {
      try { req.destroy(); } catch {}
      doneReject(Object.assign(new Error("Razorpay request cancelled by deadline/client"), { isTimeout: true, aborted: true, code: "REQUEST_DEADLINE_EXCEEDED" }));
    };
    if (sig) sig.addEventListener("abort", onAbort, { once: true });
    req.on("timeout", () => {
      try { req.destroy(); } catch {}
      doneReject(Object.assign(new Error("Razorpay API timeout"), { isTimeout: true }));
    });
    req.on("error", doneReject);
    if (data) req.write(data);
    req.end();
  }));
}

const PAY_STATE_RANK = { created: 1, pending_verification: 1, failed: 1, authorized: 2, captured: 3, refunded: 4 };
function applyMonotonicPayState(ord, nextState) {
  if (!ord || !nextState) return false;
  const norm = String(nextState || "").toLowerCase();
  const curRank = PAY_STATE_RANK[String(ord.paymentStatus || "").toLowerCase()] || 0;
  const nextRank = PAY_STATE_RANK[norm] || 0;
  if (nextRank < curRank) return false;
  if (curRank === nextRank && String(ord.paymentStatus || "").toLowerCase() === "captured" && norm !== "captured") return false;
  ord.paymentStatus = norm;
  if (norm === "captured") ord.razorpayVerified = true;
  return true;
}

async function reconcileRzpOrderState(rzpOrderId) {
  const oid = String(rzpOrderId || "").trim();
  if (!oid) return { ok: false, error: "Missing orderId" };
  let payments = [];
  let rzpOrderStatus = "";
  try {
    const pRes = await rzpRequest("GET", `/v1/orders/${encodeURIComponent(oid)}/payments`);
    if (Array.isArray(pRes?.items)) payments = pRes.items;
    const oRes = await rzpRequest("GET", `/v1/orders/${encodeURIComponent(oid)}`);
    if (oRes?.status) rzpOrderStatus = String(oRes.status).toLowerCase();
  } catch (e) {
    return { ok: false, isTimeout: !!e?.isTimeout, error: e?.message || "Reconcile error" };
  }
  const inrPays = payments.filter((p) => p && String(p.currency || "INR").toUpperCase() === "INR");
  inrPays.sort((a, b) => (PAY_STATE_RANK[String(b.status || "").toLowerCase()] || 0) - (PAY_STATE_RANK[String(a.status || "").toLowerCase()] || 0));
  const best = inrPays[0] || null;
  let paymentStatus = best ? String(best.status || "").toLowerCase() : (rzpOrderStatus === "paid" ? "captured" : "created");
  let paymentId = best?.id || "";
  if (!best) {
    const knownPayId = ORDERS.find((o) => o && o.razorpayOrderId === oid && o.razorpayPaymentId)?.razorpayPaymentId
      || Object.values(DB.rzpCheckouts || {}).find((x) => x && x.rzpOrderId === oid && x.paymentId)?.paymentId;
    if (knownPayId) {
      try {
        const pDirect = await rzpRequest("GET", `/v1/payments/${encodeURIComponent(knownPayId)}`);
        if (pDirect && pDirect.id && String(pDirect.currency || "INR").toUpperCase() === "INR") {
          paymentId = pDirect.id;
          paymentStatus = String(pDirect.status || paymentStatus).toLowerCase();
        }
      } catch {}
    }
  }
  const alreadyPaid = paymentStatus === "captured" || rzpOrderStatus === "paid";
  if (paymentId && DB.rzpCheckouts && typeof DB.rzpCheckouts === "object") {
    for (const rec of Object.values(DB.rzpCheckouts)) {
      if (rec && rec.rzpOrderId === oid) {
        applyMonotonicPayState(rec, paymentStatus);
        rec.paymentId = paymentId;
      }
    }
  }
  for (const o of ORDERS) {
    if (o && (o.razorpayOrderId === oid || (paymentId && o.razorpayPaymentId === paymentId))) {
      applyMonotonicPayState(o, paymentStatus);
      if (paymentId && !o.razorpayPaymentId) o.razorpayPaymentId = paymentId;
    }
  }
  return {
    ok: true,
    rzpOrderId: oid,
    rzpOrderStatus,
    paymentId,
    paymentStatus,
    amountPaise: Number(best?.amount || 0),
    currency: String(best?.currency || "INR").toUpperCase(),
    alreadyPaid
  };
}

function getWaCreds() {
  const waToken = String(DB.meta.waToken || WA_TOKEN || "").trim();
  const waPhoneId = String(DB.meta.waPhoneId || WA_PHONE_ID || "").trim();
  const callMeBotKey = String(DB.meta.waCallMeBotKey || CALLMEBOT_APIKEY || "").trim();
  const textMeBotKey = String(DB.meta.textMeBotKey || process.env.TEXTMEBOT_APIKEY || "").trim();
  const greenApiId = String(DB.meta.greenApiId || process.env.GREEN_API_ID || "").trim();
  const greenApiToken = String(DB.meta.greenApiToken || process.env.GREEN_API_TOKEN || "").trim();
  const defGreenUrl = (/^\d{4}/.test(greenApiId) && greenApiId.length >= 10) ? `https://${greenApiId.slice(0, 4)}.api.greenapi.com` : "https://api.green-api.com";
  const greenApiUrl = String(DB.meta.greenApiUrl || process.env.GREEN_API_URL || defGreenUrl).trim().replace(/\/+$/, "");
  const ownerPhone = String(DB.meta.ownerWaPhone || OWNER_WA_PHONE || DB.meta.phone || SHOP_PHONE || "").replace(/\D/g, "").slice(-10);
  const ntfyTopic = String(DB.meta.ntfyTopic || process.env.NTFY_TOPIC || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
  const tgBotToken = String(DB.meta.tgBotToken || process.env.TG_BOT_TOKEN || "").trim();
  const tgChatId = String(DB.meta.tgChatId || process.env.TG_CHAT_ID || "").trim();
  return { waToken, waPhoneId, callMeBotKey, textMeBotKey, greenApiId, greenApiToken, greenApiUrl, ownerPhone, ntfyTopic, tgBotToken, tgChatId };
}

function httpReqResult(label, opts, bodyBuf = null) {
  return withTraceSpan(`external.${label}`, "CLIENT", { "peer.service": label, "http.method": opts?.method || "GET" }, () => new Promise((resolve) => {
    try {
      const sig = getRequestAbortSignal();
      if (sig?.aborted) return resolve({ ok: false, aborted: true, detail: `${label}: aborted` });
      const effTimeout = getRemainingDeadlineMs(opts?.timeout || 10000);
      if (effTimeout <= 0) return resolve({ ok: false, detail: `${label}: deadline_exceeded` });
      let settled = false;
      const done = (v) => { if (!settled) { settled = true; if (sig) sig.removeEventListener("abort", onAbort); resolve(v); } };
      const req = https.request({ ...opts, timeout: effTimeout, headers: { ...getTraceHeaders(), ...(opts?.headers || {}) } }, (r) => {
        const ch = [];
        r.on("data", (d) => ch.push(d));
        r.on("end", () => {
          const txt = Buffer.concat(ch).toString("utf8").replace(/\s+/g, " ").trim().slice(0, 140);
          const ok = r.statusCode >= 200 && r.statusCode < 300;
          done({ ok, detail: ok ? "OK" : `${label} HTTP ${r.statusCode}${txt ? ": " + txt : ""}` });
        });
      });
      const onAbort = () => { try { req.destroy(); } catch {} done({ ok: false, aborted: true, detail: `${label}: aborted` }); };
      if (sig) sig.addEventListener("abort", onAbort, { once: true });
      req.on("error", (e) => done({ ok: false, detail: `${label}: ${e.message}` }));
      req.on("timeout", () => { try { req.destroy(); } catch {} done({ ok: false, detail: `${label}: timeout` }); });
      if (bodyBuf) req.write(bodyBuf);
      req.end();
    } catch (e) {
      resolve({ ok: false, detail: `${label}: ${e.message}` });
    }
  }));
}

function sendTextMeBotWa(mobile10, text) {
  const wa = getWaCreds();
  const mob = String(mobile10 || "").replace(/\D/g, "").slice(-10);
  if (!wa.textMeBotKey || mob.length !== 10 || !text) return Promise.resolve({ ok: false, detail: "TextMeBot: missing config" });
  return httpReqResult("TextMeBot", {
    hostname: "api.textmebot.com",
    path: `/send.php?recipient=+91${mob}&apikey=${encodeURIComponent(wa.textMeBotKey)}&text=${encodeURIComponent(text)}`,
    method: "GET"
  });
}

function sendGreenApiWa(mobile10, text) {
  const wa = getWaCreds();
  const mob = String(mobile10 || "").replace(/\D/g, "").slice(-10);
  if (!wa.greenApiId || !wa.greenApiToken || mob.length !== 10 || !text) return Promise.resolve({ ok: false, detail: "GreenAPI: missing config" });
  let host = "api.green-api.com";
  try { host = new URL(wa.greenApiUrl).hostname || host; } catch {}
  const data = Buffer.from(JSON.stringify({ chatId: `91${mob}@c.us`, message: text }), "utf8");
  return httpReqResult("GreenAPI", {
    hostname: host,
    path: `/waInstance${encodeURIComponent(wa.greenApiId)}/sendMessage/${encodeURIComponent(wa.greenApiToken)}`,
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": data.length }
  }, data);
}

function sendNtfyPush(topic, title, text) {
  if (!topic || !text) return Promise.resolve({ ok: false, detail: "ntfy: missing topic" });
  const safeTitle = String(title || "Parth Online Seva").replace(/[^\x20-\x7E]/g, "").trim() || "Parth Online Seva";
  const body = Buffer.from(text, "utf8");
  return httpReqResult("ntfy", {
    hostname: "ntfy.sh",
    path: `/${encodeURIComponent(topic)}`,
    method: "POST",
    headers: {
      Title: safeTitle,
      Priority: "high",
      Tags: "bell,incoming_envelope",
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Length": body.length
    }
  }, body);
}

function sendTelegramNotice(token, chatId, text) {
  if (!token || !chatId || !text) return Promise.resolve({ ok: false, detail: "Telegram: missing config" });
  const data = Buffer.from(JSON.stringify({ chat_id: chatId, text }), "utf8");
  return httpReqResult("Telegram", {
    hostname: "api.telegram.org",
    path: `/bot${token}/sendMessage`,
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": data.length }
  }, data);
}

function sendCallMeBotWa(mobile10, text) {
  const wa = getWaCreds();
  const mob = String(mobile10 || "").replace(/\D/g, "").slice(-10);
  if (!wa.callMeBotKey || mob.length !== 10 || !text) return Promise.resolve({ ok: false, detail: "CallMeBot: missing config" });
  return httpReqResult("CallMeBot", {
    hostname: "api.callmebot.com",
    path: `/whatsapp.php?phone=91${mob}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(wa.callMeBotKey)}`,
    method: "GET"
  });
}

async function sendCloudWaNotice(mobile10, text) {
  const wa = getWaCreds();
  const mob = String(mobile10 || "").replace(/\D/g, "").slice(-10);
  if (!wa.waToken || !wa.waPhoneId || mob.length !== 10 || !text) return { ok: false, detail: "MetaWA: missing config" };
  const data = Buffer.from(JSON.stringify({
    messaging_product: "whatsapp",
    to: `91${mob}`,
    type: "text",
    text: { body: text }
  }), "utf8");
  return httpReqResult("MetaWA", {
    hostname: "graph.facebook.com",
    path: `/v19.0/${wa.waPhoneId}/messages`,
    method: "POST",
    headers: { Authorization: `Bearer ${wa.waToken}`, "Content-Type": "application/json", "Content-Length": data.length }
  }, data);
}

async function notifyOwnerText(title, msg) {
  const wa = getWaCreds();
  const sentVia = [];
  const errors = [];
  const track = (name, r) => {
    if (r && r.ok) sentVia.push(name);
    else if (r && r.detail) errors.push(r.detail);
  };
  if (wa.ntfyTopic) track("ntfyPush", await sendNtfyPush(wa.ntfyTopic, title, msg));
  if (wa.tgBotToken && wa.tgChatId) track("Telegram", await sendTelegramNotice(wa.tgBotToken, wa.tgChatId, msg));
  if (wa.ownerPhone.length === 10) {
    if (wa.greenApiId && wa.greenApiToken) track("GreenAPI-WA", await sendGreenApiWa(wa.ownerPhone, msg));
    if (wa.textMeBotKey) track("TextMeBot-WA", await sendTextMeBotWa(wa.ownerPhone, msg));
    if (wa.callMeBotKey) track("CallMeBot-WA", await sendCallMeBotWa(wa.ownerPhone, msg));
    if (wa.waToken && wa.waPhoneId) track("MetaCloud-WA", await sendCloudWaNotice(wa.ownerPhone, msg));
  }
  return { ok: sentVia.length > 0, sentVia, errors };
}

async function sendGreenApiFile(mobile10, urlFile, fileName, caption) {
  const wa = getWaCreds();
  const mob = String(mobile10 || "").replace(/\D/g, "").slice(-10);
  if (!wa.greenApiId || !wa.greenApiToken || mob.length !== 10 || !urlFile) {
    return { ok: false, detail: "GreenAPI File: missing config" };
  }
  let host = "api.green-api.com";
  try { if (wa.greenApiUrl) host = new URL(wa.greenApiUrl).hostname; } catch {}
  const data = Buffer.from(JSON.stringify({
    chatId: `91${mob}@c.us`,
    urlFile: String(urlFile),
    fileName: String(fileName || "ParthOnlineSeva.pdf"),
    caption: String(caption || "")
  }), "utf8");
  return httpReqResult("GreenAPI-File", {
    hostname: host,
    path: `/waInstance${encodeURIComponent(wa.greenApiId)}/sendFileByUrl/${encodeURIComponent(wa.greenApiToken)}`,
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": data.length }
  }, data);
}

async function sendCustomerWaFile(phone, urlFile, fileName, caption) {
  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  if (digits.length !== 10 || !urlFile) return { ok: false };
  const wa = getWaCreds();
  if (wa.greenApiId && wa.greenApiToken) {
    const r = await sendGreenApiFile(digits, urlFile, fileName, caption);
    if (r && r.ok) return r;
  }
  return { ok: false };
}

async function sendCustomerWa(phone, msg) {
  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  if (digits.length !== 10) return { ok: false, detail: "Invalid customer phone" };
  const wa = getWaCreds();
  if (wa.greenApiId && wa.greenApiToken) {
    const r = await sendGreenApiWa(digits, msg);
    if (r && r.ok) return r;
  }
  if (wa.textMeBotKey) {
    const r = await sendTextMeBotWa(digits, msg);
    if (r && r.ok) return r;
  }
  if (wa.waToken && wa.waPhoneId) return sendCloudWaNotice(digits, msg);
  return { ok: false, detail: "No WA gateway configured" };
}

function getPortalBaseUrl(req) {
  const envUrl = String(process.env.RENDER_EXTERNAL_URL || process.env.PORTAL_BASE_URL || "").trim().replace(/\/+$/, "");
  if (envUrl) return envUrl;
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim() || "https";
  return host ? `${proto}://${host}` : "";
}

async function notifyOwnerWhatsApp(order) {
  const payStr = order.razorpayVerified
    ? "Razorpay Paid ✓"
    : (order.upiAutoVerified
      ? `✅ UPI Bank Verified (UTR: ${order.utr || "-"})`
      : (order.upiMismatchWarning
        ? `🚨 संशयित पेमेंट (फोनवर ₹${order.rate} जमा नाहीत! UTR: ${order.utr || "-"})`
        : `⚠️ UPI तपासा (UTR: ${order.utr || "-"})`));
  const title = order.upiMismatchWarning ? `ALERT SUSPECT #${order.token} (Rs.${order.rate})` : `New Order #${order.token} (Rs.${order.rate})`;
  const msg = `🔔 नवीन ऑनलाइन अर्ज! #${order.token}\nसेवा: ${order.cardLabel} (₹${order.rate})\nनाव: ${order.customerName}\nमोबाईल: ${order.mobile}\nपेमेंट: ${payStr}`;
  return notifyOwnerText(title, msg);
}

function parseCouponsMap() {
  const raw = String(DB.meta.coupons || process.env.PORTAL_COUPONS || "").trim();
  const map = {};
  if (!raw) return map;
  raw.split(/[,;\n]+/).forEach((part) => {
    const m = part.trim().match(/^([A-Za-z0-9_-]{2,20})\s*[:=]\s*(\d+)$/);
    if (m) map[m[1].toUpperCase()] = Math.max(0, Number(m[2]) || 0);
  });
  return map;
}

function findReferrerByCode(code) {
  const m = String(code || "").trim().toUpperCase().match(/^REF(\d{6})$/);
  if (!m) return "";
  const ord = ORDERS.find((o) => String(o.mobile || "").endsWith(m[1]));
  return ord ? String(ord.mobile || "") : m[1];
}

function computeOrderRateWithCoupon(card, sub, couponRaw, buyerMob = "", overrideBase = null, useLoyalty = false) {
  const rawBase = overrideBase != null ? Number(overrideBase) : Number((sub && sub.rate != null) ? sub.rate : card.rate);
  const baseRate = Number.isFinite(rawBase) && rawBase >= 0 ? rawBase : 0;
  if (baseRate <= 0) {
    return { baseRate: 0, discount: 0, loyaltyUsed: 0, finalRate: 0, couponCode: "", refMob: "", couponRejectReason: "" };
  }
  const code = String(couponRaw || "").trim().toUpperCase();
  const coupons = parseCouponsMap();
  if (!DB.couponUsage || typeof DB.couponUsage !== "object") DB.couponUsage = {};
  let rawDisc = 0;
  let refMob = "";
  let couponRejectReason = "";
  const cleanBuyer = String(buyerMob || "").replace(/\D/g, "").slice(-10);
  if (code && coupons[code]) {
    const usedKey = cleanBuyer.length === 10 ? `C:${cleanBuyer}:${code}` : "";
    if (usedKey && DB.couponUsage[usedKey]) {
      couponRejectReason = "हे कूपन या मोबाईल नंबरवर आधीच वापरले आहे.";
    } else {
      rawDisc = coupons[code];
    }
  } else if (/^REF\d{6}$/.test(code)) {
    const hasPriorOrder = cleanBuyer.length === 10 && ORDERS.some((o) => o && o.status !== "Rejected" && String(o.mobile || "").endsWith(cleanBuyer));
    if (cleanBuyer && cleanBuyer.endsWith(code.slice(3))) {
      couponRejectReason = "स्वतःचा रेफरल कोड वापरता येत नाही.";
    } else if (cleanBuyer.length === 10 && (DB.couponUsage[`REF:${cleanBuyer}`] || hasPriorOrder)) {
      couponRejectReason = "रेफरल सवलत फक्त पहिल्या ऑर्डरसाठी उपलब्ध आहे.";
    } else {
      refMob = findReferrerByCode(code);
      if (refMob && baseRate >= 25) rawDisc = 15;
    }
  }
  const discount = rawDisc > 0 ? Math.min(Math.max(0, baseRate - 1), rawDisc) : 0;
  let afterCoup = Math.max(1, baseRate - discount);
  let loyaltyUsed = 0;
  if (useLoyalty && cleanBuyer.length === 10 && DB.loyaltyPoints && (Number(DB.loyaltyPoints[cleanBuyer]) || 0) >= 5) {
    const avail = Number(DB.loyaltyPoints[cleanBuyer]) || 0;
    const maxCap = Math.max(0, Math.min(afterCoup - 1, Math.floor(baseRate * 0.4)));
    loyaltyUsed = Math.min(avail, maxCap);
    afterCoup = Math.max(1, afterCoup - loyaltyUsed);
  }
  return { baseRate, discount, loyaltyUsed, finalRate: afterCoup, couponCode: discount > 0 ? code : "", refMob: discount > 0 ? refMob : "", couponRejectReason };
}

function recordCouponUsage(mob, couponCode, refMob) {
  const cleanMob = String(mob || "").replace(/\D/g, "").slice(-10);
  if (cleanMob.length !== 10 || !couponCode) return;
  if (!DB.couponUsage || typeof DB.couponUsage !== "object") DB.couponUsage = {};
  if (refMob) DB.couponUsage[`REF:${cleanMob}`] = Date.now();
  else DB.couponUsage[`C:${cleanMob}:${String(couponCode).trim().toUpperCase()}`] = Date.now();
}
function creditOrderLoyalty(ord) {
  if (!ord || ord.status !== "Done" || ord._loyaltyCredited) return 0;
  const mob = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
  if (mob.length !== 10) return 0;
  if (!DB.loyaltyPoints || typeof DB.loyaltyPoints !== "object") DB.loyaltyPoints = {};
  const earn = Math.min(25, Math.max(5, Math.round((Number(ord.rate) || 50) * 0.05)));
  DB.loyaltyPoints[mob] = Math.min(500, (Number(DB.loyaltyPoints[mob]) || 0) + earn);
  ord._loyaltyCredited = true;
  return earn;
}

function findDuplicateUtr(utrClean) {
  const u = String(utrClean || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  if (u.length < 6) return null;
  return ORDERS.find((o) => o && o.status !== "Rejected" && String(o.utr || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase() === u) || null;
}

function isValidUpiUtr(raw) {
  const u = String(raw || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  if (!/^(?:\d{12}|T\d{18,24})$/.test(u)) return false;
  if (new Set(u).size < 4) return false;
  if (/01234567|12345678|23456789|98765432|87654321/.test(u)) return false;
  return true;
}

function computeProofHash(dataUrl) {
  const s = String(dataUrl || "");
  if (!/^data:(image\/[a-z0-9.+-]+|application\/pdf);base64,/i.test(s)) return { ok: false, hash: "", bytes: 0 };
  const b64 = s.split(",")[1] || "";
  const buf = Buffer.from(b64, "base64");
  if (buf.length < 2500) return { ok: false, hash: "", bytes: buf.length };
  return { ok: true, hash: crypto.createHash("sha256").update(buf).digest("hex"), bytes: buf.length };
}

function findDuplicateProofHash(hash) {
  if (!hash) return null;
  return ORDERS.find((o) => o && o.status !== "Rejected" && o.payProofHash && o.payProofHash === hash) || null;
}

function isUpiListenerActive() {
  return (Date.now() - (Number(DB.meta.upiListenerActiveAt) || 0)) < 24 * 60 * 60 * 1000;
}

function matchAndClaimUpiReceipt(utrClean, amount) {
  const list = Array.isArray(DB.upiReceipts) ? DB.upiReceipts : [];
  const now = Date.now();
  const u = String(utrClean || "").toUpperCase();
  const amt = Number(amount) || 0;
  let rx = list.find((r) => r && !r.usedByOrder && (now - Number(r.ts || 0)) < 45 * 60 * 1000 && r.utr && String(r.utr).toUpperCase() === u && Math.abs(Number(r.amount || 0) - amt) <= 1);
  if (!rx && amt > 0) {
    rx = list.find((r) => r && !r.usedByOrder && (now - Number(r.ts || 0)) < 20 * 60 * 1000 && Math.abs(Number(r.amount || 0) - amt) < 0.01);
  }
  return rx || null;
}

async function verifyIncomingOrderPayment(body, effRate, rzp) {
  const utrClean = String(body.utr || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  const payProofUrl = String(body.payProofUrl || "");
  if (body.razorpayOrderId || body.razorpayPaymentId || body.razorpaySignature) {
    if (!rzp.enabled) return { ok: false, status: 400, error: "Razorpay सेटिंग सर्व्हरवर सुरू नाही." };
    const rzpOrdId = String(body.razorpayOrderId || "").trim();
    const rzpPayId = String(body.razorpayPaymentId || "").trim();
    const hasSig = !!String(body.razorpaySignature || "").trim();
    if (!rzpOrdId || !rzpPayId) {
      return { ok: false, status: 403, error: "⚠️ Razorpay पेमेंट पूर्ण झालेले नाही!" };
    }
    if (ORDERS.some((o) => o && o.status !== "Rejected" && o.razorpayPaymentId === rzpPayId)) {
      return { ok: false, status: 400, error: "⚠️ हा Razorpay Payment ID आधीच वापरला गेला आहे!" };
    }
    if (hasSig) {
      const expected = crypto.createHmac("sha256", rzp.secret)
        .update(`${rzpOrdId}|${rzpPayId}`)
        .digest("hex");
      if (!expected || !safeEqualStr(expected, body.razorpaySignature)) {
        return { ok: false, status: 403, error: "Invalid Razorpay payment signature" };
      }
    }
    let rzpVerifiedViaApi = false;
    let rzpPayStatus = "pending_verification";
    try {
      const p = await rzpRequest("GET", `/v1/payments/${encodeURIComponent(rzpPayId)}`);
      if (p && p.id) {
        if (p.order_id && p.order_id !== rzpOrdId) {
          return { ok: false, status: 403, error: "⚠️ Razorpay Order ID जुळत नाही!" };
        }
        if (p.status !== "captured" && p.status !== "authorized") {
          return { ok: false, status: 403, error: `⚠️ Razorpay पेमेंट पूर्ण झालेले नाही (${p.status})!` };
        }
        if (String(p.currency || "INR").toUpperCase() !== "INR") {
          return { ok: false, status: 403, error: "⚠️ पेमेंट चलन INR असणे आवश्यक आहे!" };
        }
        if (Number(p.amount || 0) < Math.round(effRate * 100)) {
          return { ok: false, status: 403, error: `⚠️ पेमेंट रक्कम कमी आहे! कृपया ₹${effRate} पूर्ण भरा.` };
        }
        rzpPayStatus = p.status === "captured" ? "captured" : "authorized";
        rzpVerifiedViaApi = true;
      } else if (p && p._httpStatus && p._httpStatus >= 400 && p._httpStatus < 500) {
        return { ok: false, status: 403, error: "⚠️ Razorpay पेमेंट नोंद सापडली नाही." };
      }
    } catch {}
    if (!hasSig && (!rzpVerifiedViaApi || rzpPayStatus !== "captured")) {
      return { ok: false, status: 403, error: "⚠️ Razorpay पेमेंट स्वाक्षरी किंवा थेट सर्व्हर पडताळणी अपूर्ण आहे!" };
    }
    if (!rzpVerifiedViaApi) {
      const rec = PENDING_RZP_ORDERS.get(rzpOrdId)
        || Object.values(DB.rzpCheckouts || {}).find((x) => x && x.rzpOrderId === rzpOrdId);
      if (!rec || String(rec.currency || "INR").toUpperCase() !== "INR" || Number(rec.amount || 0) < Number(effRate || 0)) {
        return { ok: false, status: 403, error: "⚠️ पेमेंट रक्कम पडताळणी होऊ शकली नाही. कृपया पुन्हा प्रयत्न करा." };
      }
    }
    return {
      ok: true, razorpayVerified: rzpPayStatus === "captured", paymentStatus: rzpPayStatus, upiAutoVerified: false, upiMismatchWarning: false,
      payMethod: "Razorpay", payProofUrl: "", payProofHash: "", utrClean: "", rzpPayId, matchedRx: null
    };
  }
  if (rzp.enabled && DB.meta.manualUpiDisabled) {
    return { ok: false, status: 403, error: "🔒 सध्या पोर्टलवर फक्त Razorpay ऑटो-व्हेरिफाय पेमेंट स्वीकारले जाते!" };
  }
  if (!isValidUpiUtr(utrClean)) {
    return { ok: false, status: 400, error: "⚠️ बनावट किंवा अपूर्ण UTR! कृपया GPay / PhonePe / Paytm मधील अचूक १२ अंकी UTR / UPI Ref क्रमांक टाका." };
  }
  const pf = computeProofHash(payProofUrl);
  if (!pf.ok) {
    return { ok: false, status: 400, error: "⚠️ वैध पेमेंट यशस्वी स्क्रीनशॉट (फोटो/PDF, किमान 3KB) अपलोड करा." };
  }
  const dupOrd = findDuplicateUtr(utrClean);
  if (dupOrd) {
    return { ok: false, status: 400, error: `⚠️ हा UTR क्रमांक आधीच वापरला गेला आहे (#${dupOrd.token})! कृपया नवीन पेमेंटचा अचूक UTR टाका.` };
  }
  const dupImg = findDuplicateProofHash(pf.hash);
  if (dupImg) {
    return { ok: false, status: 400, error: `⚠️ हाच पेमेंट स्क्रीनशॉट आधीच्या ऑर्डर (#${dupImg.token}) मध्ये वापरला गेला आहे! बनावट/जुना फोटो चालणार नाही.` };
  }
  const rx = matchAndClaimUpiReceipt(utrClean, effRate);
  const listenerLive = isUpiListenerActive();
  if (!rx && DB.meta.strictUpiMatch && listenerLive) {
    return { ok: false, status: 402, error: `⚠️ ₹${effRate} पेमेंट अद्याप केंद्राच्या फोनवर जमा झालेले दिसत नाही! कृपया आधी UPI ने पेमेंट करा व ३० सेकंदांनी पुन्हा प्रयत्न करा.` };
  }
  return {
    ok: true,
    razorpayVerified: false,
    upiAutoVerified: !!rx,
    upiMismatchWarning: listenerLive && !rx,
    payMethod: rx ? "UPI_SMS_Verified" : "UPI_QR",
    payProofUrl,
    payProofHash: pf.hash,
    utrClean,
    rzpPayId: "",
    matchedRx: rx
  };
}

function computeShopLiveStatus() {
  const mode = String(DB.meta.shopStatusMode || "auto");
  const pendingQueue = ORDERS.filter((o) => o.status !== "Done" && o.status !== "Rejected").length;
  const estWaitMins = pendingQueue > 0 ? pendingQueue * 10 : 0;
  if (mode === "open") return { shopStatusMode: mode, shopOpen: true, pendingQueue, estWaitMins };
  if (mode === "closed") return { shopStatusMode: mode, shopOpen: false, pendingQueue, estWaitMins };
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  const hr = ist.getUTCHours() + ist.getUTCMinutes() / 60;
  const day = ist.getUTCDay();
  const shopOpen = day !== 0 && hr >= 8.5 && hr <= 21.0;
  return { shopStatusMode: mode, shopOpen, pendingQueue, estWaitMins };
}

const server = http.createServer((req, res) => {
  res._req = req;
  const startHr = process.hrtime.bigint();
  const rawCid = String(req.headers?.["x-correlation-id"] || req.headers?.["x-request-id"] || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 48);
  const cid = rawCid || ("cor_" + crypto.randomBytes(6).toString("hex"));
  req._cid = cid;
  res._cid = cid;
  const safePath0 = String(req.url || "/").split("?")[0].slice(0, 100);
  const reqAbortCtrl = new AbortController();
  const deadlineMs = getDefaultRequestDeadlineMs();
  const deadlineAt = Date.now() + deadlineMs;
  const isPayRoute = /create-razorpay-order|submit-order|submit-cart|pay-due|checkout/i.test(safePath0);
  let deadlineTimer = setTimeout(() => {
    reqAbortCtrl.abort(Object.assign(new Error("Request deadline exceeded"), { isDeadlineExceeded: true, isTimeout: true, code: "REQUEST_DEADLINE_EXCEEDED" }));
    const sendDeadlineTimeout = () => {
      if (!res.headersSent && !res.writableEnded) {
        sendJson(res, 504, {
          ok: false,
          code: "REQUEST_DEADLINE_EXCEEDED",
          ...(isPayRoute ? { ambiguousTimeout: true, reconcileRequired: true, reconcileUrl: "/api/checkout/reconcile" } : {}),
          error: isPayRoute
            ? "पेमेंट / विनंतीची वेळ संपली आहे — पुन्हा पैसे कापले जाऊ नयेत म्हणून आधी पेमेंट स्थिती तपासा."
            : "विनंतीची वेळ संपली आहे — कृपया थोड्या वेळाने पुन्हा प्रयत्न करा."
        });
      }
    };
    if (isPayRoute) {
      const grace = setTimeout(sendDeadlineTimeout, 250);
      if (typeof grace.unref === "function") grace.unref();
    } else {
      sendDeadlineTimeout();
    }
  }, deadlineMs);
  if (typeof deadlineTimer.unref === "function") deadlineTimer.unref();
  const clearDeadlineTimer = () => { if (deadlineTimer) { clearTimeout(deadlineTimer); deadlineTimer = null; } };
  req.on("aborted", () => {
    clearDeadlineTimer();
    reqAbortCtrl.abort(Object.assign(new Error("Client aborted request"), { isClientAbort: true, code: "CLIENT_CLOSED" }));
  });
  res.on("close", () => {
    clearDeadlineTimer();
    if (!res.writableEnded) {
      reqAbortCtrl.abort(Object.assign(new Error("Client disconnected before response completed"), { isClientAbort: true, code: "CLIENT_CLOSED" }));
    }
  });
  return withTraceSpan("http.server", "SERVER", { "http.method": req.method || "GET", "url.path": safePath0 }, async (rootSpan) => {
    const tpHdr = `00-${rootSpan.traceId}-${rootSpan.spanId}-01`;
    res.setHeader("traceparent", tpHdr);
    res.on("finish", () => {
      clearDeadlineTimer();
      const durationMs = Number(((Number(process.hrtime.bigint() - startHr)) / 1e6).toFixed(2));
      const safePath = String(req.url || "/").split("?")[0].slice(0, 100);
      const status = Number(res.statusCode || 200);
      rootSpan.attributes["http.status_code"] = status;
      if (status >= 500) rootSpan.ok = false;
      const lvl = status >= 500 ? "error" : (status >= 400 ? "warn" : "info");
      recordRouteLatency(`${req.method || "GET"} ${safePath}`, durationMs);
      recordSloOutcome(status, durationMs, safePath);
      logStructured(lvl, "http.request", {
        method: req.method || "GET",
        path: safePath,
        status,
        durationMs,
        traceId: rootSpan.traceId,
        ...(req.auth?.role ? { role: req.auth.role } : {})
      }, req);
    });
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Shop-Pin, X-Idempotency-Key, X-Correlation-Id, traceparent", "Access-Control-Expose-Headers": "X-Correlation-Id, traceparent", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "X-Correlation-Id": cid });
      return res.end();
    }

    try {
      const u = new URL(req.url, `http://127.0.0.1:${PORT}`);

      // Lightweight first-party reachability check: non-blocking, supports HEAD/GET, no internal diagnostics leaked
      if ((req.method === "GET" || req.method === "HEAD") && (u.pathname === "/health" || u.pathname === "/api/health")) {
        if (req.method === "HEAD") {
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, no-cache, must-revalidate", "X-Content-Type-Options": "nosniff" });
          return res.end();
        }
        return sendJson(res, 200, { ok: true, service: "parth-online-seva-portal", ts: Date.now() });
      }

    const secGate = await enforceCrowdSecAndWaf(req, res, u);
    if (!secGate.ok) return;

    const routeRl = consumeRouteRateLimit(req, u.pathname);
    if (!routeRl.ok) {
      return sendJson(res, 429, {
        ok: false,
        code: "RATE_LIMITED",
        retryAfterSec: routeRl.retryAfterSec,
        error: `⏳ खूप जास्त विनंत्या पाठवल्या आहेत. कृपया ${routeRl.retryAfterSec} सेकंदांनी पुन्हा प्रयत्न करा.`
      }, { "Retry-After": String(routeRl.retryAfterSec) });
    }

    const isGetOrHead = req.method === "GET" || req.method === "HEAD";
    if (isGetOrHead && (u.pathname === "/" || u.pathname === "/index.html" || u.pathname === "/track")) {
      const ua = String(req.headers["user-agent"] || "");
      if (/whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|slackbot|linkedinbot|discordbot|pinterest|skypeuripreview/i.test(ua)) {
        const baseUrl = getPortalBaseUrl(req) || "https://parth-online-seva-portal-k6r7.onrender.com";
        const svcId = String(u.searchParams.get("svc") || "").trim();
        const cards = getEffectiveCards();
        const svcObj = svcId ? cards.find((c) => c.id === svcId) : null;
        const sh = String(DB.meta.shop || SHOP_NAME || "Parth Online Seva").trim();
        const title = svcObj
          ? `${svcObj.ic || "📄"} ${svcObj.lbl} (₹${svcObj.rate}) • ${sh}`
          : `${sh} • महा-ई-सेवा व CSC डिजिटल सेवा पोर्टल`;
        const desc = svcObj
          ? `${svcObj.feeNote || "घरबसल्या ऑनलाईन अर्ज व सेवा"} — थेट मोबाईलवरून अर्ज करा आणि WhatsApp वर PDF मिळवा!`
          : "घरबसल्या मोबाईलवरून PAN, ७/१२, दाखले, पशुधन योजना व स्मार्ट कार्ड अर्ज करा आणि थेट WhatsApp वर PDF मिळवा!";
        const pageUrl = `${baseUrl}${u.pathname === "/" ? "/" : u.pathname}${svcObj ? `?svc=${encodeURIComponent(svcObj.id)}` : ""}`;
        const ogImg = `${baseUrl}/og-banner.png`;
        const botHtml = `<!doctype html><html lang="mr"><head><meta charset="utf-8"/><title>${escHtml(title)}</title><meta name="description" content="${escHtml(desc)}"/><link rel="image_src" href="${escHtml(ogImg)}"/><meta itemprop="image" content="${escHtml(ogImg)}"/><meta property="og:type" content="website"/><meta property="og:url" content="${escHtml(pageUrl)}"/><meta property="og:site_name" content="${escHtml(sh)}"/><meta property="og:title" content="${escHtml(title)}"/><meta property="og:description" content="${escHtml(desc)}"/><meta property="og:image" content="${escHtml(ogImg)}"/><meta property="og:image:secure_url" content="${escHtml(ogImg)}"/><meta property="og:image:type" content="image/png"/><meta property="og:image:width" content="1200"/><meta property="og:image:height" content="630"/><meta name="twitter:card" content="summary_large_image"/><meta name="twitter:image" content="${escHtml(ogImg)}"/></head><body><h1>${escHtml(title)}</h1><p>${escHtml(desc)}</p></body></html>`;
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Length": Buffer.byteLength(botHtml),
          "Cache-Control": "public, max-age=300",
          "Vary": "User-Agent, Accept-Encoding",
          "X-Content-Type-Options": "nosniff"
        });
        return res.end(req.method === "HEAD" ? undefined : botHtml);
      }
      return sendStaticFile(req, res, path.join(__dirname, "public", "index.html"), "text/html; charset=utf-8", "no-cache, must-revalidate", { "Vary": "User-Agent, Accept-Encoding" });
    }
    if (isGetOrHead && (u.pathname === "/og-banner.png" || u.pathname === "/og-banner.webp")) {
      const reqW = Number(u.searchParams.get("w") || 0);
      const wantOrig = u.searchParams.get("original") === "1";
      const acceptHdr = String(req.headers.accept || "").toLowerCase();
      const supportsWebp = u.pathname === "/og-banner.webp" || (!wantOrig && /\bimage\/webp\b/.test(acceptHdr));
      const webpFile = (reqW > 0 && reqW <= 640 && fs.existsSync(path.join(__dirname, "public", "og-banner-640.webp")))
        ? "og-banner-640.webp"
        : "og-banner.webp";
      if (supportsWebp && fs.existsSync(path.join(__dirname, "public", webpFile))) {
        if (!sendStaticFile(req, res, path.join(__dirname, "public", webpFile), "image/webp", "public, max-age=604800, stale-while-revalidate=86400", { "Vary": "Accept, Accept-Encoding" })) {
          return sendJson(res, 404, { ok: false });
        }
        return;
      }
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "og-banner.png"), "image/png", "public, max-age=604800, stale-while-revalidate=86400", { "Vary": "Accept, Accept-Encoding" })) {
        return sendJson(res, 404, { ok: false });
      }
      return;
    }
    if (isGetOrHead && u.pathname === "/manifest.json") {
      return sendStaticFile(req, res, path.join(__dirname, "public", "manifest.json"), "application/manifest+json; charset=utf-8", "public, max-age=86400");
    }
    if (isGetOrHead && u.pathname === "/sw.js") {
      return sendStaticFile(req, res, path.join(__dirname, "public", "sw.js"), "application/javascript; charset=utf-8", "no-cache, must-revalidate");
    }
    if (isGetOrHead && u.pathname === "/icon.svg") {
      return sendStaticFile(req, res, path.join(__dirname, "public", "icon.svg"), "image/svg+xml; charset=utf-8", "public, max-age=604800, stale-while-revalidate=86400");
    }
    if (isGetOrHead && u.pathname === "/portal_addons.js") {
      sendStaticFile(req, res, path.join(__dirname, "public", "portal_addons.js"), "application/javascript; charset=utf-8", "public, max-age=3600, stale-while-revalidate=86400");
      return;
    }
    if (isGetOrHead && u.pathname === "/portal_v61_suite.js") {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "portal_v61_suite.js"), "application/javascript; charset=utf-8", "public, max-age=3600, stale-while-revalidate=86400")) {
        sendCompressed(req, res, 200, "application/javascript; charset=utf-8", "");
      }
      return;
    }
    if (isGetOrHead && u.pathname === "/portal_scanner.js") {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "portal_scanner.js"), "application/javascript; charset=utf-8", "public, max-age=3600, stale-while-revalidate=86400")) {
        sendCompressed(req, res, 200, "application/javascript; charset=utf-8", "");
      }
      return;
    }
    if (isGetOrHead && u.pathname === "/portal_scanseprint.js") {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "portal_scanseprint.js"), "application/javascript; charset=utf-8", "public, max-age=3600, stale-while-revalidate=86400")) {
        sendCompressed(req, res, 200, "application/javascript; charset=utf-8", "");
      }
      return;
    }
    if (isGetOrHead && u.pathname === "/portal_motion.js") {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "portal_motion.js"), "application/javascript; charset=utf-8", "public, max-age=3600, stale-while-revalidate=86400")) {
        sendCompressed(req, res, 200, "application/javascript; charset=utf-8", "");
      }
      return;
    }
    if (isGetOrHead && u.pathname === "/portal_motion.css") {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "portal_motion.css"), "text/css; charset=utf-8", "public, max-age=3600, stale-while-revalidate=86400")) {
        sendCompressed(req, res, 200, "text/css; charset=utf-8", "");
      }
      return;
    }
    if (isGetOrHead && (u.pathname === "/pdfjs/pdf.min.mjs" || u.pathname === "/pdfjs/pdf.worker.min.mjs")) {
      const fn = u.pathname.endsWith("worker.min.mjs") ? "pdf.worker.min.mjs" : "pdf.min.mjs";
      const fp = path.join(__dirname, "public", "pdfjs", fn);
      if (!sendStaticFile(req, res, fp, "application/javascript; charset=utf-8", "public, max-age=86400")) {
        return sendJson(res, 404, { ok: false, error: "PDF module not found" });
      }
      return;
    }
    if (isGetOrHead && u.pathname === "/portal_v63_orders.js") {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "portal_v63_orders.js"), "application/javascript; charset=utf-8", "public, max-age=300, must-revalidate")) {
        sendCompressed(req, res, 200, "application/javascript; charset=utf-8", "");
      }
      return;
    }
    if (isGetOrHead && u.pathname === "/jsQR.min.js") {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "jsQR.min.js"), "application/javascript; charset=utf-8", "public, max-age=86400")) {
        sendCompressed(req, res, 200, "application/javascript; charset=utf-8", "");
      }
      return;
    }
    if (isGetOrHead && u.pathname === "/mh-geo.json") {
      return sendStaticFile(req, res, path.join(__dirname, "public", "mh_geo.json"), "application/json; charset=utf-8", "public, max-age=86400");
    }
    if (isGetOrHead && u.pathname === "/mh-villages.json") {
      const vgz = fs.readFileSync(path.join(__dirname, "public", "mh_villages.json.gz"));
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Encoding": "gzip", "Cache-Control": "public, max-age=86400", "Content-Length": vgz.length });
      return res.end(req.method === "HEAD" ? undefined : vgz);
    }
    if (isGetOrHead && u.pathname.startsWith("/forms/")) {
      const fname = path.basename(decodeURIComponent(u.pathname.slice(7)));
      if (!/^[A-Za-z0-9_.-]+\.(?:docx|pdf)$/i.test(fname)) {
        return sendJson(res, 404, { ok: false, error: "Template not found" });
      }
      const formsDir = path.resolve(__dirname, "public", "forms");
      const targetPath = path.resolve(formsDir, fname);
      if (!targetPath.startsWith(formsDir + path.sep)) {
        return sendJson(res, 403, { ok: false, error: "Forbidden" });
      }
      const mimeType = fname.toLowerCase().endsWith(".pdf")
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      if (!sendStaticFile(req, res, targetPath, mimeType, "public, max-age=86400", { "Content-Disposition": `attachment; filename="${fname}"` })) {
        return sendJson(res, 404, { ok: false, error: "Template not found" });
      }
      return;
    }

    await ensureCloudHydrated();

    if (req.method === "POST" && u.pathname === "/api/decode-aadhaar-qr") {
      const body = await readJsonBody(req, 32 * 1024);
      const digits = String(body.raw || "").replace(/\s+/g, "");
      if (!/^\d{60,}$/.test(digits)) {
        return sendJson(res, 400, { ok: false, error: "वैध आधार Secure QR संख्या नाही." });
      }
      try {
        let n = BigInt(digits);
        let hex = n.toString(16);
        if (hex.length % 2) hex = "0" + hex;
        const bytes = Buffer.from(hex, "hex");
        const zlib = require("zlib");
        let dec = null;
        for (const fn of [() => zlib.inflateSync(bytes), () => zlib.inflateRawSync(bytes), () => zlib.unzipSync(bytes)]) {
          try { dec = fn(); if (dec && dec.length) break; } catch {}
        }
        if (!dec || !dec.length) return sendJson(res, 400, { ok: false, error: "आधार QR डेटा डिकोड होऊ शकला नाही." });
        const fields = [];
        let start = 0;
        for (let i = 0; i < dec.length && fields.length < 18; i++) {
          if (dec[i] === 255) {
            fields.push(dec.slice(start, i).toString("latin1"));
            start = i + 1;
          }
        }
        const vOff = /^V\d+$/i.test(fields[0] || "") ? 1 : 0;
        const idx = (k) => String(fields[k + vOff] || "").trim();
        const refId = idx(1);
        const last4 = refId.slice(0, 4).replace(/\D/g, "");
        const addr = [idx(8), idx(13), idx(7), idx(9), idx(11)].filter(Boolean).join(", ");
        return sendJson(res, 200, {
          ok: true,
          info: {
            last4,
            name: idx(2),
            dob: idx(3),
            gender: idx(4),
            fatherName: idx(5).replace(/^(S\/O|D\/O|W\/O|C\/O)[:\s]*/i, "").trim(),
            district: idx(6),
            pincode: idx(10).replace(/\D/g, "").slice(0, 6),
            state: idx(12),
            taluka: idx(14),
            village: idx(15) || idx(11) || idx(9),
            address: addr
          }
        });
      } catch {
        return sendJson(res, 400, { ok: false, error: "आधार Secure QR फॉरमॅट अवैध आहे." });
      }
    }

    if (isGetOrHead && (u.pathname === "/agent" || u.pathname === "/agent.html")) {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "agent.html"), "text/html; charset=utf-8", "no-cache, must-revalidate")) {
        return sendJson(res, 404, { ok: false, error: "agent.html missing" });
      }
      return;
    }

    if (req.method === "GET" && (u.pathname === "/display" || u.pathname === "/display.html")) {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "display.html"), "text/html; charset=utf-8", "public, max-age=60, must-revalidate")) {
        return sendJson(res, 404, { ok: false, error: "display.html missing" });
      }
      return;
    }

    if (req.method === "GET" && u.pathname === "/api/display") {
      const startEpoch = redisCacheEpoch;
      const startWriteSeq = primaryWriteSeq;
      const ryw = getReadYourWritesState(req);
      const cached = await redisCacheGet(REDIS_CACHE_KEYS.display);
      const cacheCaughtUp = cached && Number(cached._rywSeq || 0) >= Number(ryw.seq || 0);
      const rywBypass = !!(ryw.ok && (!cached || !cacheCaughtUp));
      if (cached && cached.ok && startEpoch === redisCacheEpoch && !rywBypass) {
        return sendJson(res, 200, cached, { "X-Cache": "HIT", "X-Read-Source": "copy" });
      }
      const tdy = new Date().toDateString();
      const maskName = (s) => {
        const parts = String(s || "ग्राहक").trim().split(/\s+/);
        return parts[0] ? (parts[0] + (parts[1] ? (" " + parts[1].charAt(0) + ".") : "")) : "ग्राहक";
      };
      const nowServing = ORDERS.filter((o) => o.status !== "Done" && o.status !== "Rejected").slice(0, 12).map((o) => ({
        token: o.token || "WEB",
        name: maskName(o.customerName),
        service: o.cardLabel || o.cardType || "सेवा"
      }));
      const readyTokens = ORDERS.filter((o) => o.status === "Done" && (!o.ts || new Date(Number(o.ts)).toDateString() === tdy)).slice(0, 12).map((o) => ({
        token: o.token || "WEB",
        name: maskName(o.customerName),
        service: o.cardLabel || o.cardType || "सेवा"
      }));
      const payload = {
        ok: true,
        _rywSeq: startWriteSeq,
        shop: DB.meta.shop || SHOP_NAME,
        banner: DB.meta.banner || SHOP_BANNER,
        phone: DB.meta.phone || SHOP_PHONE,
        nowServing,
        readyTokens,
        promoRates: getEffectiveCards().slice(0, 12).map((c) => ({ lbl: c.lbl, rate: c.rate, ic: c.ic || "📄" })),
        ts: Date.now()
      };
      if (startEpoch === redisCacheEpoch) {
        redisCacheSetEx(REDIS_CACHE_KEYS.display, REDIS_CACHE_TTLS.display, payload).catch(() => {});
      }
      return sendJson(res, 200, payload, {
        "X-Cache": rywBypass ? "RYW_PRIMARY" : (getCloudDbKind() === "upstash" ? "MISS" : "BYPASS"),
        "X-Read-Source": "primary"
      });
    }

    if (req.method === "GET" && u.pathname === "/api/shop.vcf") {
      const tel = String(DB.meta.phone || SHOP_PHONE).replace(/\D/g, "").slice(-10);
      const vcf = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `FN:${DB.meta.shop || SHOP_NAME}`,
        `ORG:${DB.meta.shop || SHOP_NAME}`,
        tel ? `TEL;TYPE=CELL:+91${tel}` : "",
        `ADR;TYPE=WORK:;;${(DB.meta.address || SHOP_ADDR || "").replace(/[\r\n]+/g, " ")};;;;`,
        `URL:${getPortalBaseUrl(req) || "https://parth-online-seva-portal-k6r7.onrender.com"}`,
        "END:VCARD"
      ].filter(Boolean).join("\r\n");
      res.writeHead(200, { "Content-Type": "text/vcard; charset=utf-8", "Content-Disposition": 'attachment; filename="ParthOnlineSeva.vcf"' });
      return res.end(vcf);
    }

    if (isGetOrHead && (u.pathname === "/card" || u.pathname === "/card.html")) {
      const sh = escHtml(DB.meta.shop || SHOP_NAME), ph = String(DB.meta.phone || SHOP_PHONE).replace(/\D/g, "").slice(-10), addr = escHtml(DB.meta.address || SHOP_ADDR), upi = escHtml(DB.meta.upi || SHOP_UPI), mp = safeHttpUrl(DB.meta.mapUrl || SHOP_MAP_URL);
      const topCards = getEffectiveCards().slice(0, 14).map((c) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed #E2E8F0;font-size:13px;"><span>${escHtml(c.ic || "📄")} ${escHtml(c.lbl)}</span><b style="color:#15803D;">₹${escHtml(c.rate)}</b></div>`).join("");
      const baseUrl = getPortalBaseUrl(req) || "https://parth-online-seva-portal-k6r7.onrender.com";
      const ogImg = escHtml(`${baseUrl}/og-banner.png?v=2`);
      const cardUrl = escHtml(`${baseUrl}/card`);
      const html = `<!doctype html><html lang="mr"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${sh} • Digital Card</title><meta property="og:type" content="website"/><meta property="og:url" content="${cardUrl}"/><meta property="og:site_name" content="${sh}"/><meta property="og:title" content="${sh} • डिजिटल व्हिजिटिंग कार्ड व सेवा दरपत्रक"/><meta property="og:description" content="सर्व शासकीय सेवा, दाखले, ७/१२, PAN व स्मार्ट कार्ड — घरबसल्या अर्ज करा!"/><meta property="og:image" content="${ogImg}"/><meta property="og:image:secure_url" content="${ogImg}"/><meta property="og:image:type" content="image/png"/><meta property="og:image:width" content="1200"/><meta property="og:image:height" content="630"/><meta name="twitter:card" content="summary_large_image"/><style>body{font-family:system-ui,-apple-system,sans-serif;background:#F1F5F9;margin:0;padding:16px;color:#0F172A}.card{max-width:440px;margin:0 auto;background:#FFF;border-radius:18px;overflow:hidden;box-shadow:0 12px 30px rgba(15,23,42,.12);border:1px solid #CBD5E1}.hdr{background:linear-gradient(135deg,#0b2543,#174a78);color:#FFF;padding:20px;text-align:center;border-bottom:4px solid #ff6a00}.btn{display:block;text-align:center;padding:11px;border-radius:10px;font-weight:900;text-decoration:none;margin-top:8px;font-size:14px}</style></head><body><div class="card"><div class="hdr"><div style="font-size:21px;font-weight:900;">🏛️ ${sh}</div><div style="font-size:12px;opacity:.9;margin-top:4px;">महा-ई-सेवा केंद्र • CSC • ऑनलाइन अर्ज व प्रिंट</div>${addr ? `<div style="font-size:12px;margin-top:5px;color:#FDE68A;">📍 ${addr}</div>` : ""}</div><div style="padding:16px;"><a class="btn" style="background:#15803D;color:#FFF;" href="/">🌐 घरबसल्या ऑनलाईन अर्ज करा →</a><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;"><a class="btn" style="background:#1D4ED8;color:#FFF;" href="/api/shop.vcf">📇 नंबर सेव्ह (.vcf)</a><a class="btn" style="background:#DCFCE7;color:#15803D;" href="https://wa.me/91${ph}">💬 WhatsApp</a></div>${mp ? `<a class="btn" style="background:#FEF3C7;color:#92400E;" target="_blank" rel="noopener noreferrer" href="${escHtml(mp)}">🗺️ दुकानाचा रस्ता (Google Map)</a>` : ""}${upi ? `<div style="margin-top:10px;text-align:center;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;padding:8px;font-size:12.5px;font-weight:800;">💳 पेमेंट UPI: <b style="color:#1D4ED8;">${upi}</b></div>` : ""}<div style="margin-top:14px;font-weight:900;font-size:14px;color:#0b2543;">📋 प्रमुख सेवा व दर:</div>${topCards}</div></div></body></html>`;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": Buffer.byteLength(html), "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN" });
      return res.end(req.method === "HEAD" ? undefined : html);
    }

    if (isGetOrHead && (u.pathname === "/admin" || u.pathname === "/admin.html")) {
      if (!sendStaticFile(req, res, path.join(__dirname, "public", "admin.html"), "text/html; charset=utf-8", "no-cache, must-revalidate")) {
        return sendJson(res, 404, { ok: false, error: "admin.html missing" });
      }
      return;
    }

    if (req.method === "GET" && u.pathname === "/api/config") {
      const startEpoch = redisCacheEpoch;
      const startWriteSeq = primaryWriteSeq;
      const ryw = getReadYourWritesState(req);
      const cachedCfg = await redisCacheGet(REDIS_CACHE_KEYS.config);
      const cacheCaughtUp = cachedCfg && Number(cachedCfg._rywSeq || 0) >= Number(ryw.seq || 0);
      const rywBypass = !!(ryw.ok && (!cachedCfg || !cacheCaughtUp));
      if (cachedCfg && cachedCfg.ok && startEpoch === redisCacheEpoch && !rywBypass) {
        return sendJson(res, 200, cachedCfg, { "Cache-Control": "no-cache, must-revalidate", "X-Cache": "HIT", "X-Read-Source": "copy" });
      }
      const rzp = getRzpCreds();
      const fbList = Array.isArray(FEEDBACKS) ? FEEDBACKS : [];
      const ratingCount = fbList.length;
      const ratingAvg = ratingCount
        ? Number((fbList.reduce((s, f) => s + (Number(f.stars) || 5), 0) / ratingCount).toFixed(1))
        : null;
      const recentReviews = fbList.filter((f) => Number(f.stars) >= 4 && f.comment).slice(0, 6);
      const cfgPayload = {
        ok: true,
        _rywSeq: startWriteSeq,
        shop: DB.meta.shop || SHOP_NAME,
        upi: DB.meta.upi || SHOP_UPI,
        phone: DB.meta.phone || SHOP_PHONE,
        address: DB.meta.address || SHOP_ADDR,
        mapUrl: DB.meta.mapUrl || SHOP_MAP_URL,
        banner: DB.meta.banner || SHOP_BANNER,
        holidayNotice: DB.meta.holidayNotice || "",
        ...computeShopLiveStatus(),
        razorpayEnabled: rzp.enabled,
        razorpayKeyId: rzp.id,
        manualUpiDisabled: !!(rzp.enabled && DB.meta.manualUpiDisabled),
        strictUpiMatch: !!DB.meta.strictUpiMatch,
        upiListenerActive: isUpiListenerActive(),
        expressFee: Number(DB.meta.expressFee) || 20,
        printBwRate: Number(DB.meta.printBwRate) || 2,
        printColorRate: Number(DB.meta.printColorRate) || 10,
        printDuplexRate: Number(DB.meta.printDuplexRate) || 3,
        printLegalRate: Number(DB.meta.printLegalRate) || 3,
        printA3Rate: Number(DB.meta.printA3Rate) || 15,
        printBindingRate: Number(DB.meta.printBindingRate) || 30,
        dailyOrderCap: Number(DB.meta.dailyOrderCap) || 0,
        todayOrdersCount: ORDERS.filter((o) => o.ts && new Date(Number(o.ts)).toDateString() === new Date().toDateString()).length,
        ratesCount: Object.keys(DB.rates).length,
        ratesUpdatedAt: Number(DB.meta.ratesUpdatedAt) || 0,
        ratingAvg,
        ratingCount,
        recentReviews,
        customCards: Array.isArray(DB.customCards) ? DB.customCards : [],
        customSubOpts: (DB.customSubOpts && typeof DB.customSubOpts === "object") ? DB.customSubOpts : {},
        hiddenIds: Array.isArray(DB.hiddenIds) ? DB.hiddenIds : [],
        serviceOverrides: (DB.serviceOverrides && typeof DB.serviceOverrides === "object") ? DB.serviceOverrides : {},
        cards: getEffectiveCards()
      };
      if (startEpoch === redisCacheEpoch && cloudHydratedOk) {
        redisCacheSetEx(REDIS_CACHE_KEYS.config, REDIS_CACHE_TTLS.config, cfgPayload).catch(() => {});
      }
      return sendJson(res, 200, cfgPayload, {
        "Cache-Control": (rywBypass || !cloudHydratedOk) ? "no-store, no-cache, must-revalidate" : "no-cache, must-revalidate",
        "X-Cache": rywBypass ? "RYW_PRIMARY" : (getCloudDbKind() === "upstash" ? "MISS" : "BYPASS"),
        "X-Read-Source": "primary",
        "X-Cloud-Hydrated": cloudHydratedOk ? "1" : "0",
        "X-Cloud-Diag": `r=${Number(lastCloudDiag?.rSt || 0)}:${String(lastCloudDiag?.rErr || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 24)};m=${Number(lastCloudDiag?.mSt || 0)}:${String(lastCloudDiag?.mErr || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 24)}`
      });
    }

    if (req.method === "GET" && u.pathname === "/api/bot-challenge") {
      return sendJson(res, 200, { ok: true, challenge: issueBotPuzzle() });
    }

    if (req.method === "POST" && u.pathname === "/api/bot-challenge/verify") {
      const body = await readJsonBody(req, 8 * 1024);
      const ip = getClientIp(req);
      if (verifyBotPuzzle(body.botChallengeToken, body.botChallengeAnswer)) {
        BOT_SUSPICION_MAP.delete(ip);
        const cookieStr = issueBotClearanceCookie(req, ip, 1800);
        return sendJson(res, 200, { ok: true, verified: true }, { "Set-Cookie": cookieStr });
      }
      const nextPuzzle = issueBotPuzzle();
      return sendJson(res, 403, { ok: false, code: "BOT_CHALLENGE_REQUIRED", challenge: nextPuzzle, error: "कोड्याचे उत्तर चुकले — कृपया पुन्हा सोडवा." });
    }

    if (req.method === "POST" && u.pathname === "/api/feedback") {
      const body = await readJsonBody(req, 32 * 1024);
      const botChk = checkBotShield(req, body, "feedback");
      if (!botChk.ok) return sendJson(res, botChk.status, { ok: false, code: botChk.code, ...(botChk.challenge ? { challenge: botChk.challenge } : {}), error: botChk.error });
      const stars = Math.min(5, Math.max(1, Math.round(Number(body.stars) || 5)));
      const fb = {
        id: "fb_" + Date.now(),
        token: String(body.token || "").trim().slice(0, 20),
        customerName: String(body.customerName || "ग्राहक").trim().slice(0, 60),
        cardLabel: String(body.cardLabel || "ऑनलाईन सेवा").trim().slice(0, 60),
        stars,
        comment: String(body.comment || "").trim().slice(0, 220),
        ts: Date.now()
      };
      FEEDBACKS.unshift(fb);
      if (FEEDBACKS.length > 100) FEEDBACKS.length = 100;
      if (fb.token) {
        const ord = ORDERS.find((o) => String(o.token || "") === fb.token);
        if (ord) ord.ratedStars = stars;
      }
      await saveDb();
      const ratingCount = FEEDBACKS.length;
      const ratingAvg = Number((FEEDBACKS.reduce((s, f) => s + (Number(f.stars) || 5), 0) / ratingCount).toFixed(1));
      return sendJson(res, 200, { ok: true, ratingAvg, ratingCount, feedback: fb });
    }

    if (req.method === "POST" && u.pathname === "/api/track/resubmit") {
      const body = await readJsonBody(req, 15 * 1024 * 1024);
      const ord = ORDERS.find((o) => o.id === body.id);
      if (!ord) return sendJson(res, 404, { ok: false, error: "ऑर्डर सापडली नाही." });
      const ordMob = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
      const savedPin = (ordMob.length === 10 && DB.trackPins) ? String(DB.trackPins[ordMob] || "") : "";
      const agCodeArg = String(body.agentCode || "").trim().toUpperCase();
      const agPinArg = String(body.agentPin || "").trim();
      const bearerAg = extractBearerToken(req);
      let okAgent = false;
      if (bearerAg) {
        const av = verifyAuthAccessToken(bearerAg);
        if (!av.ok) {
          return sendJson(res, 401, { ok: false, code: av.code || "UNAUTHENTICATED", error: av.expired ? "एजंट सत्र संपले — कृपया पुन्हा लॉगिन करा." : "अवैध एजंट टोकन." });
        }
        if (av.payload.role !== "agent" || String(ord.agentCode || "").toUpperCase() !== String(av.payload.sub || "").toUpperCase()) {
          return sendJson(res, 403, { ok: false, code: "FORBIDDEN", error: "ही ऑर्डर दुसऱ्या एजंट/खात्याची आहे (Forbidden)." });
        }
        okAgent = true;
      } else if (agCodeArg && agPinArg) {
        const agRlKey = `agresub:${getClientIp(req)}:${agCodeArg}`;
        const agRl = checkAuthRateLimit(agRlKey, 8);
        if (!agRl.ok) return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: agRl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा एजंट PIN! ${agRl.mins} मिनिटांनी प्रयत्न करा.` });
        const agObj = Array.isArray(DB.agents) ? DB.agents.find((a) => String(a.code || "").toUpperCase() === agCodeArg) : null;
        const agCheck = verifyAgentPinAndUpgrade(agObj, agPinArg);
        if (agCheck.ok) {
          if (agCheck.upgraded) await saveDb();
          clearAuthFail(agRlKey);
          if (String(ord.agentCode || "").toUpperCase() !== agCodeArg) {
            return sendJson(res, 403, { ok: false, code: "FORBIDDEN", error: "ही ऑर्डर दुसऱ्या एजंट/खात्याची आहे (Forbidden)." });
          }
          okAgent = true;
        } else {
          recordAuthFail(agRlKey);
          return sendJson(res, 401, { ok: false, code: "UNAUTHENTICATED", error: "अवैध एजंट PIN." });
        }
      }
      const qRaw = String(body.q || "").trim().toUpperCase().replace(/^#/, "");
      const qDigits = qRaw.replace(/\D/g, "").slice(-10);
      const okCust = (qRaw && String(ord.token || "").toUpperCase() === qRaw) || (qDigits.length === 10 && String(ord.mobile || "").endsWith(qDigits));
      if (!okAgent) {
        if (!okCust) return sendJson(res, 403, { ok: false, error: "ऑर्डर पडताळणी जुळली नाही." });
        if (savedPin) {
          const pinRlKey = `resub:${getClientIp(req)}:${ordMob}`;
          const pinRl = checkAuthRateLimit(pinRlKey, 8);
          if (!pinRl.ok) return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: pinRl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा Track PIN! ${pinRl.mins} मिनिटांनी प्रयत्न करा.` });
          const tpCheck = verifyTrackPinAndUpgrade(ordMob, String(body.pin || "").trim());
          if (!tpCheck.ok) {
            recordAuthFail(pinRlKey);
            return sendJson(res, 403, { ok: false, error: "Track PIN आवश्यक आहे." });
          }
          if (tpCheck.upgraded) await saveDb();
          clearAuthFail(pinRlKey);
        }
      }
      if (ord.status === "Done") return sendJson(res, 400, { ok: false, error: "ही ऑर्डर आधीच पूर्ण झाली आहे." });
      const rawFileArr = Array.isArray(body.files) ? body.files : (Array.isArray(body.attachments) ? body.attachments : null);
      const newFiles = [];
      if (rawFileArr) {
        for (const x of rawFileArr.filter((z) => z && z.dataUrl).slice(0, 8)) {
          const fv = validateUploadDataUrl(x.dataUrl, x.mime || "");
          if (!fv.ok) return sendJson(res, 400, { ok: false, error: fv.error });
          newFiles.push({
            name: String(x.fileName || x.name || "Reupload_Doc.jpg").slice(0, 80),
            mime: fv.mime,
            dataUrl: String(x.dataUrl)
          });
        }
      } else if (body.dataUrl) {
        const fv = validateUploadDataUrl(body.dataUrl, body.mime || "");
        if (!fv.ok) return sendJson(res, 400, { ok: false, error: fv.error });
        newFiles.push({
          name: String(body.fileName || "Reupload_Doc.jpg").slice(0, 80),
          mime: fv.mime,
          dataUrl: String(body.dataUrl)
        });
      }
      if (newFiles.length) {
        ord.dataUrl = newFiles[0].dataUrl;
        ord.fileName = newFiles.map((f) => f.name).join(", ");
        ord.mime = newFiles[0].mime;
        ord.attachments = [...newFiles, ...(Array.isArray(ord.attachments) ? ord.attachments : [])].slice(0, 8);
      }
      if (body.utr) {
        const cleanReUtr = String(body.utr).replace(/[^0-9A-Za-z]/g, "").toUpperCase();
        if (!isValidUpiUtr(cleanReUtr)) {
          return sendJson(res, 400, { ok: false, error: "⚠️ कृपया अचूक १२ अंकी UTR / UPI Ref क्रमांक टाका." });
        }
        const dupRe = findDuplicateUtr(cleanReUtr);
        if (dupRe && dupRe.id !== ord.id) {
          return sendJson(res, 400, { ok: false, error: `⚠️ हा UTR आधीच ऑर्डर #${dupRe.token} मध्ये वापरला आहे!` });
        }
        ord.utr = cleanReUtr;
      }
      if (body.correctedDetails && typeof body.correctedDetails === "object") {
        if (!ord.details || typeof ord.details !== "object") ord.details = {};
        const cd = body.correctedDetails;
        ["district", "taluka", "village", "gatNo", "pincode", "aadhaarNo", "fatherName", "dob", "address"].forEach((k) => {
          if (typeof cd[k] === "string" && cd[k].trim()) ord.details[k] = cd[k].trim();
        });
        if (typeof cd.gatNo === "string" && cd.gatNo.trim()) ord.details.docNo = cd.gatNo.trim();
        if (typeof cd.customerName === "string" && cd.customerName.trim()) ord.customerName = cd.customerName.trim();
      }
      const noteTxt = String(body.note || "").trim();
      ord.status = "Pending";
      ord.resubmittedAt = Date.now();
      ord.statusNote = noteTxt ? `पुन्हा अपलोड / दुरुस्ती: ${noteTxt}` : "ग्राहकाने दुरुस्त माहिती / कागदपत्र पुन्हा पाठवले आहे";
      await saveDb();
      notifyOwnerText(`Resubmit #${ord.token}`, `🔁 ग्राहकाने पुन्हा कागदपत्र/माहिती पाठवली! #${ord.token}\nनाव: ${ord.customerName} (${ord.mobile})\nसेवा: ${ord.cardLabel}\nटीप: ${ord.statusNote}`).catch(() => {});
      return sendJson(res, 200, { ok: true, resubmittedAt: ord.resubmittedAt });
    }

    if (req.method === "GET" && u.pathname === "/api/deep-link/resolve") {
      const kind = String(u.searchParams.get("kind") || "").trim().toLowerCase();
      const target = String(u.searchParams.get("target") || "").trim().slice(0, 64);
      const q = String(u.searchParams.get("q") || target).trim().toUpperCase().replace(/^#/, "");
      const pinParam = String(u.searchParams.get("pin") || "").trim();
      const unavail = () => sendJson(res, 404, {
        ok: false,
        unavailable: true,
        code: "CONTENT_UNAVAILABLE",
        error: "ही माहिती सध्या उपलब्ध नाही (कदाचित ती काढली असेल, मुदत संपली असेल किंवा ती पाहण्याची परवानगी नसेल)."
      });

      if (kind === "service") {
        if (!/^[a-z0-9_]{2,32}$/i.test(target)) return unavail();
        const card = getEffectiveCards().find((c) => c && c.id === target);
        if (!card) return unavail();
        return sendJson(res, 200, { ok: true, kind: "service", target: card.id, label: card.lbl });
      }

      if (kind === "admin_tab") {
        if (!requireShopPin(req, res)) return;
        const allowed = new Set(["orders", "rep", "cfg"]);
        if (!allowed.has(target)) return unavail();
        return sendJson(res, 200, { ok: true, kind: "admin_tab", target });
      }

      if (kind === "admin_order") {
        if (!requireShopPin(req, res)) return;
        if (!/^[A-Za-z0-9_.-]{2,48}$/.test(target)) return unavail();
        const ord = [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])].find((o) =>
          o && (String(o.id || "") === target || String(o.token || "").toUpperCase() === target.toUpperCase())
        );
        if (!ord) return unavail();
        return sendJson(res, 200, { ok: true, kind: "admin_order", id: ord.id, token: ord.token, status: ord.status });
      }

      if (kind === "agent_order") {
        const bearer = extractBearerToken(req);
        if (!bearer) return sendJson(res, 401, { ok: false, code: "UNAUTHENTICATED", error: "एजंट लॉगिन आवश्यक आहे." });
        const av = verifyAuthAccessToken(bearer);
        if (!av.ok) return sendJson(res, 401, { ok: false, code: av.code || "UNAUTHENTICATED", error: "एजंट सत्र संपले." });
        if (av.payload.role !== "agent") return unavail();
        if (!/^[A-Za-z0-9_.-]{2,48}$/.test(target)) return unavail();
        const agSub = String(av.payload.sub || "").toUpperCase();
        const ord = ORDERS.find((o) =>
          o && (String(o.id || "") === target || String(o.token || "").toUpperCase() === target.toUpperCase())
        );
        // Never leak existence of orders belonging to another agent or deleted orders!
        if (!ord || String(ord.agentCode || "").toUpperCase() !== agSub) return unavail();
        return sendJson(res, 200, { ok: true, kind: "agent_order", id: ord.id, token: ord.token, status: ord.status });
      }

      if (kind === "track") {
        if (!/^(?:WEB-[A-Z0-9]{3,14}|[6-9]\d{9}|web_[0-9_]{6,28})$/i.test(q)) return unavail();
        const digits = q.replace(/\D/g, "").slice(-10);
        const isFullTok = q.startsWith("WEB-");
        const pool = [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])];
        const ord = pool.find((o) =>
          o && ((isFullTok && String(o.token || "").toUpperCase() === q) || (digits.length === 10 && String(o.mobile || "").endsWith(digits)) || String(o.id || "") === q)
        );
        if (!ord) return unavail();
        const m10 = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
        const tpCheck = verifyTrackPinAndUpgrade(m10, pinParam);
        if (!tpCheck.ok) {
          return sendJson(res, 200, { ok: true, kind: "track", pinRequired: true, target: ord.token });
        }
        if (tpCheck.upgraded) await saveDb();
        return sendJson(res, 200, { ok: true, kind: "track", id: ord.id, token: ord.token, status: ord.status });
      }

      return unavail();
    }

    if (req.method === "GET" && u.pathname === "/api/track") {
      const q = String(u.searchParams.get("q") || "").trim().toUpperCase().replace(/^#/, "");
      const pinParam = String(u.searchParams.get("pin") || "").trim();
      const digits = q.replace(/\D/g, "").slice(-10);
      const isFullTok = q.startsWith("WEB-") && q.length >= 7;
      if (!q || (digits.length < 10 && !isFullTok)) {
        return sendJson(res, 400, { ok: false, error: "कृपया १० अंकी मोबाईल नंबर किंवा पूर्ण टोकन (उदा. WEB-101 / WEB-A1B2C3) टाका." });
      }
      const combinedPool = [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])];
      const rawMatches = combinedPool.filter((o) =>
        (isFullTok && String(o.token || "").toUpperCase() === q) ||
        (digits.length === 10 && String(o.mobile || "").endsWith(digits))
      ).slice(0, 20);
      const mobForLoy = digits.length === 10 ? digits : String(rawMatches[0]?.mobile || "").replace(/\D/g, "").slice(-10);
      const savedPin = (mobForLoy.length === 10 && DB.trackPins) ? String(DB.trackPins[mobForLoy] || "") : "";
      const trkRlKey = `trk:${getClientIp(req)}:${mobForLoy || q}`;
      if (savedPin) {
        const rl = checkAuthRateLimit(trkRlKey, 8);
        if (!rl.ok) {
          return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: rl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा Track PIN! कृपया ${rl.mins} मिनिटांनी प्रयत्न करा.` });
        }
        const tpCheck = verifyTrackPinAndUpgrade(mobForLoy, pinParam);
        if (!tpCheck.ok) {
          if (pinParam) recordAuthFail(trkRlKey);
          return sendJson(res, 200, {
            ok: true,
            pinRequired: true,
            wrongPin: !!pinParam,
            mobileMasked: mobForLoy.replace(/(\d{2})\d{5}(\d{3})/, "$1*****$2"),
            orders: []
          });
        }
        if (tpCheck.upgraded) await saveDb();
        clearAuthFail(trkRlKey);
      }
      const matches = rawMatches.map((o) => ({
        id: o.id,
        token: o.token,
        cardType: o.cardType,
        subOptId: o.subOptId || "",
        cardLabel: o.cardLabel,
        rate: o.rate,
        discount: o.discount || 0,
        couponCode: o.couponCode || "",
        isUrgent: !!o.isUrgent,
        advanceMode: !!o.advanceMode,
        extraFeeReq: Number(o.extraFeeReq || 0),
        extraFeeNote: o.extraFeeNote || "",
        extraFeePaid: Number(o.extraFeePaid || 0),
        dueAmt: Number(o.dueAmt || 0),
        govtFee: Number(o.govtFee || 0),
        govtAppNo: o.govtAppNo || "",
        deliveryStatus: o.deliveryStatus || "",
        visitSlot: o.visitSlot || "",
        deliveryMode: o.deliveryMode || "",
        expectedReadyStr: o.expectedReadyStr || "",
        correctionTicket: !!o.correctionTicket,
        correctionNote: o.correctionNote || "",
        docStatus: o.docStatus || null,
        attNames: Array.isArray(o.attachments) ? o.attachments.map((a) => a.name || "Doc") : [],
        comboSteps: Array.isArray(o.comboSteps) ? o.comboSteps : [],
        otpRequested: !!o.otpRequested,
        otpRequestNote: o.otpRequestNote || "",
        customerOtpEntered: !!o.customerOtp,
        postTrackingNo: o.postTrackingNo || "",
        postCarrier: o.postCarrier || "",
        refundInfo: o.refundInfo || null,
        hasPickupSignature: !!o.pickupSignature,
        editRequest: o.editRequest || null,
        auditLog: Array.isArray(o.auditLog) ? o.auditLog.slice(-10) : [],
        hasSubmissionProof: !!(o.submissionProof && o.submissionProof.dataUrl),
        submissionProofName: o.submissionProof?.name || "",
        submissionProofTs: o.submissionProof?.ts || 0,
        hasGovtChallan: !!(o.govtChallan && o.govtChallan.dataUrl),
        govtChallanName: o.govtChallan?.name || "",
        payMethod: o.payMethod || (o.razorpayVerified ? "Razorpay" : "UPI_QR"),
        utr: o.utr || "",
        razorpayVerified: !!o.razorpayVerified,
        customerName: o.customerName,
        mobile: o.mobile || "",
        details: maskTrackDetails(o.details),
        status: o.status,
        statusNote: o.statusNote || "",
        ts: o.ts,
        hasReadyPdf: !!(o.readyFile && o.readyFile.dataUrl),
        readyFileName: o.readyFile?.name || "",
        mediaUrls: buildSignedOrderMediaUrls(o, "customer", o.token || mobForLoy || "")
      }));
      const loyaltyBonus = (mobForLoy.length === 10 && DB.loyaltyPoints) ? (Number(DB.loyaltyPoints[mobForLoy]) || 0) : 0;
      const vaultCount = (mobForLoy.length === 10 && DB.vault && Array.isArray(DB.vault[mobForLoy])) ? DB.vault[mobForLoy].length : 0;
      return sendJson(res, 200, { ok: true, orders: matches, loyaltyBonus, pinEnabled: !!savedPin, vaultCount });
    }

    if (req.method === "POST" && u.pathname === "/api/track/set-pin") {
      const body = await readJsonBody(req, 16 * 1024);
      const mob = String(body.mobile || "").replace(/\D/g, "").slice(-10);
      const newPin = String(body.newPin || "").replace(/\D/g, "").slice(0, 4);
      const oldPin = String(body.oldPin || "").trim();
      const verifyTok = String(body.token || "").trim().toUpperCase().replace(/^#/, "");
      if (mob.length !== 10) return sendJson(res, 400, { ok: false, error: "१० अंकी मोबाईल नंबर आवश्यक आहे." });
      if (!DB.trackPins || typeof DB.trackPins !== "object") DB.trackPins = {};
      const curPin = String(DB.trackPins[mob] || "");
      const setPinRlKey = `setpin:${getClientIp(req)}:${mob}`;
      const setPinRl = checkAuthRateLimit(setPinRlKey, 8);
      if (!setPinRl.ok) return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: setPinRl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा PIN प्रयत्न! कृपया ${setPinRl.mins} मिनिटांनी प्रयत्न करा.` });
      const hasOrd = ORDERS.some((o) => String(o.mobile || "").endsWith(mob) && (!verifyTok || String(o.token || "").toUpperCase() === verifyTok));
      if (!hasOrd) {
        recordAuthFail(setPinRlKey);
        return sendJson(res, 403, { ok: false, error: "अर्ज पडताळणी जुळली नाही." });
      }
      if (curPin && !verifySecretPin(curPin, oldPin).ok) {
        recordAuthFail(setPinRlKey);
        return sendJson(res, 403, { ok: false, error: "सध्याचा PIN चुकीचा आहे." });
      }
      clearAuthFail(setPinRlKey);
      if (!newPin) delete DB.trackPins[mob];
      else if (newPin.length !== 4) return sendJson(res, 400, { ok: false, error: "कृपया नेमका ४ अंकी PIN टाका." });
      else DB.trackPins[mob] = hashSecretPin(newPin);
      await saveDb();
      return sendJson(res, 200, { ok: true, pinEnabled: !!DB.trackPins[mob] });
    }

    if (req.method === "POST" && u.pathname === "/api/track/submit-otp") {
      const body = await readJsonBody(req, 16 * 1024);
      const otp = String(body.otp || "").replace(/\D/g, "").slice(0, 8);
      const tokClean = String(body.token || "").trim().toUpperCase().replace(/^#/, "");
      const ord = ORDERS.find((o) => (body.id ? o.id === body.id : true) && tokClean && String(o.token || "").toUpperCase() === tokClean);
      if (!ord) return sendJson(res, 404, { ok: false, error: "अर्ज सापडला नाही." });
      const mobArg = String(body.mobile || "").replace(/\D/g, "").slice(-10);
      const ordMob = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
      if (ordMob && mobArg !== ordMob) return sendJson(res, 403, { ok: false, error: "अर्ज पडताळणी जुळली नाही." });
      const savedPin = (ordMob.length === 10 && DB.trackPins) ? String(DB.trackPins[ordMob] || "") : "";
      const otpRlKey = `otp:${getClientIp(req)}:${tokClean || ordMob}`;
      const otpRl = checkAuthRateLimit(otpRlKey, 10);
      if (!otpRl.ok) return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: otpRl.retryAfterSec, error: `⏳ खूप वेळा OTP प्रयत्न! कृपया ${otpRl.mins} मिनिटांनी प्रयत्न करा.` });
      if (savedPin && !verifyTrackPinAndUpgrade(ordMob, String(body.pin || "").trim()).ok) {
        recordAuthFail(otpRlKey);
        return sendJson(res, 403, { ok: false, error: "Track PIN आवश्यक आहे." });
      }
      clearAuthFail(otpRlKey);
      if (otp.length < 4) return sendJson(res, 400, { ok: false, error: "कृपया वैध ४ ते ८ अंकी OTP टाका." });
      ord.customerOtp = otp;
      ord.customerOtpAt = Date.now();
      ord.otpRequested = false;
      appendAudit(ord, "Customer", `पोर्टलवर Live OTP दिला (${otp})`);
      await saveDb();
      notifyOwnerText(`Live OTP #${ord.token}`, `🔐 ग्राहकाने Live OTP टाकला! #${ord.token}\nनाव: ${ord.customerName}\nOTP: *${otp}*`).catch(() => {});
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && u.pathname === "/api/track/request-edit") {
      const body = await readJsonBody(req, 32 * 1024);
      const tokClean = String(body.token || "").trim().toUpperCase().replace(/^#/, "");
      const ord = ORDERS.find((o) => (body.id ? o.id === body.id : true) && tokClean && String(o.token || "").toUpperCase() === tokClean);
      if (!ord) return sendJson(res, 404, { ok: false, error: "अर्ज सापडला नाही." });
      const mobArg = String(body.mobile || "").replace(/\D/g, "").slice(-10);
      const ordMob = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
      if (ordMob && mobArg !== ordMob) return sendJson(res, 403, { ok: false, error: "अर्ज पडताळणी जुळली नाही." });
      const savedPin = (ordMob.length === 10 && DB.trackPins) ? String(DB.trackPins[ordMob] || "") : "";
      const otpRlKey = `otp:${getClientIp(req)}:${tokClean || ordMob}`;
      const otpRl = checkAuthRateLimit(otpRlKey, 10);
      if (!otpRl.ok) return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: otpRl.retryAfterSec, error: `⏳ खूप वेळा OTP प्रयत्न! कृपया ${otpRl.mins} मिनिटांनी प्रयत्न करा.` });
      if (savedPin && !verifyTrackPinAndUpgrade(ordMob, String(body.pin || "").trim()).ok) {
        recordAuthFail(otpRlKey);
        return sendJson(res, 403, { ok: false, error: "Track PIN आवश्यक आहे." });
      }
      clearAuthFail(otpRlKey);
      if (ord.status !== "Pending") return sendJson(res, 400, { ok: false, error: "फक्त Pending अर्जातच तपशील दुरुस्ती विनंती करता येते." });
      const note = String(body.note || "").trim().slice(0, 200);
      if (!note) return sendJson(res, 400, { ok: false, error: "कृपया कोणता बदल करायचा ते लिहा." });
      ord.editRequest = { note, status: "Pending", ts: Date.now() };
      appendAudit(ord, "Customer", `माहिती बदलाची विनंती: ${note}`);
      await saveDb();
      notifyOwnerText(`Edit Request #${ord.token}`, `✏️ ग्राहकाने माहिती दुरुस्ती मागितली! #${ord.token}\nनाव: ${ord.customerName}\nबदल: ${note}`).catch(() => {});
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && u.pathname === "/api/track/correction-ticket") {
      const body = await readJsonBody(req, 32 * 1024);
      const tokClean = String(body.token || "").trim().toUpperCase().replace(/^#/, "");
      const ord = ORDERS.find((o) => (body.id ? o.id === body.id : true) && tokClean && String(o.token || "").toUpperCase() === tokClean);
      if (!ord) return sendJson(res, 404, { ok: false, error: "अर्ज सापडला नाही." });
      const mobArg = String(body.mobile || "").replace(/\D/g, "").slice(-10);
      const ordMob = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
      if (ordMob && mobArg !== ordMob) return sendJson(res, 403, { ok: false, error: "अर्ज पडताळणी जुळली नाही." });
      const savedPin = (ordMob.length === 10 && DB.trackPins) ? String(DB.trackPins[ordMob] || "") : "";
      const otpRlKey = `otp:${getClientIp(req)}:${tokClean || ordMob}`;
      const otpRl = checkAuthRateLimit(otpRlKey, 10);
      if (!otpRl.ok) return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: otpRl.retryAfterSec, error: `⏳ खूप वेळा OTP प्रयत्न! कृपया ${otpRl.mins} मिनिटांनी प्रयत्न करा.` });
      if (savedPin && !verifyTrackPinAndUpgrade(ordMob, String(body.pin || "").trim()).ok) {
        recordAuthFail(otpRlKey);
        return sendJson(res, 403, { ok: false, error: "Track PIN आवश्यक आहे." });
      }
      clearAuthFail(otpRlKey);
      const msg = String(body.note || "").trim().slice(0, 240);
      if (!msg) return sendJson(res, 400, { ok: false, error: "कृपया काय दुरुस्ती हवी ते लिहा." });
      ord.correctionTicket = true;
      ord.correctionNote = msg;
      ord.correctionTs = Date.now();
      await saveDb();
      notifyOwnerText(`Correction #${ord.token}`, `🛠️ ग्राहकाची दुरुस्ती तिकीट! #${ord.token}\nनाव: ${ord.customerName} (${ord.mobile})\nसेवा: ${ord.cardLabel}\nतक्रार/दुरुस्ती: ${msg}`).catch(() => {});
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && u.pathname === "/api/leads/callback") {
      const body = await readJsonBody(req, 16 * 1024);
      const botChk = checkBotShield(req, body, "leads_callback");
      if (!botChk.ok) return sendJson(res, botChk.status, { ok: false, code: botChk.code, ...(botChk.challenge ? { challenge: botChk.challenge } : {}), error: botChk.error });
      const name = String(body.name || "").trim().slice(0, 80);
      const mob = String(body.mobile || "").replace(/\D/g, "").slice(-10);
      const service = String(body.service || "सर्वसाधारण माहिती").trim().slice(0, 80);
      const note = String(body.note || "").trim().slice(0, 200);
      if (!name || mob.length !== 10) return sendJson(res, 400, { ok: false, error: "नाव व १० अंकी मोबाईल नंबर आवश्यक आहे." });
      if (!Array.isArray(DB.leads)) DB.leads = [];
      const lead = { id: "lead_" + Date.now(), name, mobile: mob, service, note, status: "New", ts: Date.now() };
      DB.leads.unshift(lead);
      DB.leads = DB.leads.slice(0, 100);
      await saveDb();
      notifyOwnerText(`Callback Lead: ${name}`, `📞 मोफत कॉल-बॅक / कागदपत्र तपासणी विनंती!\nनाव: ${name} (${mob})\nसेवा: ${service}${note ? `\nप्रश्न: ${note}` : ""}`).catch(() => {});
      return sendJson(res, 200, { ok: true, id: lead.id });
    }

    if (req.method === "GET" && u.pathname === "/api/check-duplicate") {
      const mob = String(u.searchParams.get("mobile") || "").replace(/\D/g, "").slice(-10);
      const ct = String(u.searchParams.get("cardType") || "").trim();
      const cutoff = Date.now() - 15 * 86400000;
      const dup = (mob.length === 10 && ct) ? ORDERS.find((o) =>
        String(o.mobile || "").endsWith(mob) &&
        o.cardType === ct &&
        o.status !== "Done" && o.status !== "Rejected" &&
        Number(o.ts || 0) >= cutoff
      ) : null;
      return sendJson(res, 200, { ok: true, duplicate: dup ? { status: dup.status, ts: dup.ts, cardLabel: dup.cardLabel } : null });
    }

    if (req.method === "GET" && u.pathname === "/api/vault") {
      const mob = String(u.searchParams.get("mobile") || "").replace(/\D/g, "").slice(-10);
      const pinParam = String(u.searchParams.get("pin") || "").trim();
      const tokParam = String(u.searchParams.get("token") || "").trim().toUpperCase().replace(/^#/, "");
      if (mob.length !== 10) return sendJson(res, 200, { ok: true, docs: [] });
      const list = (DB.vault && Array.isArray(DB.vault[mob])) ? DB.vault[mob] : [];
      if (!list.length) return sendJson(res, 200, { ok: true, docs: [] });
      const curPin = (DB.trackPins && DB.trackPins[mob]) ? String(DB.trackPins[mob]) : "";
      const vltRlKey = `vlt:${getClientIp(req)}:${mob}`;
      const rl = checkAuthRateLimit(vltRlKey, 8);
      if (!rl.ok) {
        return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: rl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा प्रयत्न! कृपया ${rl.mins} मिनिटांनी प्रयत्न करा.` });
      }
      const allPool = [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])];
      const tokMatchesMob = !!(tokParam && allPool.some((o) => String(o.mobile || "").endsWith(mob) && String(o.token || "").toUpperCase() === tokParam));
      const tpCheck = verifyTrackPinAndUpgrade(mob, pinParam);
      const pinOk = !!(curPin && pinParam && tpCheck.ok);
      const unlocked = curPin ? pinOk : tokMatchesMob;
      if (!unlocked) {
        if (pinParam || tokParam) recordAuthFail(vltRlKey);
        return sendJson(res, 200, {
          ok: true,
          pinRequired: !!curPin,
          tokenRequired: !curPin,
          wrongPin: !!(pinParam || tokParam),
          docCount: list.length,
          docs: []
        });
      }
      let reencrypted = false;
      const outDocs = list.map((d) => {
        if (!d || typeof d !== "object") return d;
        const dec = decryptSensitiveValue(d.dataUrl || "");
        if (dec.needsReencrypt && dec.plaintext) {
          d.dataUrl = encryptSensitiveValue(dec.plaintext);
          reencrypted = true;
        }
        return { ...d, dataUrl: dec.plaintext, keyVersion: getEncryptionKeyStatus().activeKid };
      });
      if (tpCheck.upgraded || reencrypted) await saveDb();
      clearAuthFail(vltRlKey);
      return sendJson(res, 200, { ok: true, pinRequired: false, tokenRequired: false, docs: outDocs });
    }

    if (req.method === "GET" && u.pathname === "/api/loyalty") {
      const m10 = String(u.searchParams.get("mobile") || "").replace(/\D/g, "").slice(-10);
      const points = (m10.length === 10 && DB.loyaltyPoints) ? (Number(DB.loyaltyPoints[m10]) || 0) : 0;
      return sendJson(res, 200, { ok: true, points });
    }

    if (req.method === "GET" && u.pathname === "/api/pincode") {
      const pin = String(u.searchParams.get("pin") || "").replace(/\D/g, "").slice(0, 6);
      if (pin.length !== 6) return sendJson(res, 400, { ok: false, error: "६ अंकी Pincode टाका" });
      try {
        const raw = await new Promise((resolve, reject) => {
          const r = https.get(`https://api.postalpincode.in/pincode/${pin}`, { timeout: 5000 }, (resp) => {
            const b = []; resp.on("data", (d) => b.push(d)); resp.on("end", () => resolve(Buffer.concat(b).toString("utf8")));
          });
          r.on("error", reject);
          r.on("timeout", () => { r.destroy(); reject(new Error("timeout")); });
        });
        const j = JSON.parse(raw || "[]");
        const po = Array.isArray(j) && j[0]?.PostOffice?.[0];
        if (!po) return sendJson(res, 200, { ok: false });
        return sendJson(res, 200, { ok: true, pin, post: po.Name || "", taluka: po.Block || po.Taluk || "", district: po.District || "", state: po.State || "" });
      } catch {
        return sendJson(res, 200, { ok: false });
      }
    }

    if (req.method === "POST" && u.pathname === "/api/validate-coupon") {
      const body = await readJsonBody(req, 16 * 1024);
      const cardsNow = getEffectiveCards();
      let calc;
      if (Array.isArray(body.cartItems) && body.cartItems.length) {
        let baseTot = 0;
        for (const ci of body.cartItems.slice(0, 12)) {
          const c = cardsNow.find((x) => x.id === ci.cardType);
          if (!c) return sendJson(res, 400, { ok: false, error: "अवैध सेवा निवडली आहे." });
          const s = Array.isArray(c.subOpts) && ci.subOptId ? c.subOpts.find((x) => x.sid === ci.subOptId) : null;
          baseTot += Number((s && s.rate != null) ? s.rate : c.rate) || 0;
        }
        calc = computeOrderRateWithCoupon(cardsNow[0], null, body.couponCode, body.buyerMobile || "", baseTot);
      } else {
        const card = cardsNow.find((c) => c.id === body.cardType);
        if (!card) return sendJson(res, 400, { ok: false, error: "अवैध सेवा निवडली आहे." });
        const sub = Array.isArray(card.subOpts) && body.subOptId ? card.subOpts.find((s) => s.sid === body.subOptId) : null;
        calc = computeOrderRateWithCoupon(card, sub, body.couponCode, body.buyerMobile || "", null);
      }
      if (!calc.couponCode) {
        return sendJson(res, 200, { ok: false, error: calc.couponRejectReason || "अवैध किंवा कालबाह्य कूपन / रेफरल कोड" });
      }
      return sendJson(res, 200, { ok: true, baseRate: calc.baseRate, discount: calc.discount, loyaltyUsed: calc.loyaltyUsed, finalRate: calc.finalRate, couponCode: calc.couponCode });
    }

    if (req.method === "POST" && u.pathname === "/api/media/refresh") {
      const body = await readJsonBody(req, 16 * 1024);
      const id = String(body.id || "").trim();
      const kind = String(body.kind || "ready").trim();
      const allO = [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])];
      const ord = allO.find((o) => o.id === id);
      if (!ord) return sendJson(res, 404, { ok: false, error: "ऑर्डर सापडली नाही." });
      const targetFile = kind === "proof" ? ord?.submissionProof : (kind === "challan" ? ord?.govtChallan : ord?.readyFile);
      if (!targetFile || !targetFile.dataUrl) return sendJson(res, 404, { ok: false, error: "तयार फाईल अद्याप उपलब्ध नाही." });
      if (kind === "ready" && Number(ord.dueAmt) > 0) {
        return sendJson(res, 402, { ok: false, dueAmt: Number(ord.dueAmt), error: `⚠️ PDF डाउनलोड करण्यासाठी बाकी रक्कम ₹${Number(ord.dueAmt)} भरा.` });
      }
      let grantedRole = "";
      let grantedSub = "";
      const bearer = extractBearerToken(req);
      if (bearer) {
        const av = verifyAuthAccessToken(bearer);
        if (!av.ok) return sendJson(res, 401, { ok: false, code: av.code || "UNAUTHENTICATED", error: av.expired ? "सत्र संपले — कृपया पुन्हा लॉगिन करा." : "अवैध टोकन." });
        if (av.payload.role === "admin") {
          grantedRole = "admin"; grantedSub = "admin";
        } else if (av.payload.role === "agent") {
          if (String(ord.agentCode || "").toUpperCase() !== String(av.payload.sub || "").toUpperCase()) {
            return sendJson(res, 403, { ok: false, code: "FORBIDDEN", error: "ही फाईल दुसऱ्या एजंटच्या ऑर्डरची आहे (Forbidden)." });
          }
          grantedRole = "agent"; grantedSub = String(av.payload.sub || "").toUpperCase();
        }
      } else {
        const q = String(body.q || "").trim().toUpperCase().replace(/^#/, "");
        const pinParam = String(body.pin || "").trim();
        const digits = q.replace(/\D/g, "").slice(-10);
        const m10 = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
        const savedPin = (m10.length === 10 && DB.trackPins) ? String(DB.trackPins[m10] || "") : "";
        const dlRlKey = `dl:${getClientIp(req)}:${m10 || ord.id}`;
        if (savedPin) {
          const rl = checkAuthRateLimit(dlRlKey, 8);
          if (!rl.ok) return sendJson(res, 429, { ok: false, retryAfterSec: rl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा Track PIN! कृपया ${rl.mins} मिनिटांनी प्रयत्न करा.` });
        }
        const okCust = (q && String(ord.token || "").toUpperCase() === q) || (digits.length === 10 && String(ord.mobile || "").endsWith(digits));
        if (!okCust) return sendJson(res, 401, { ok: false, code: "UNAUTHENTICATED", error: "पडताळणी आवश्यक आहे — कृपया पुन्हा लॉगिन/ट्रॅक करा." });
        const tpCheck = verifyTrackPinAndUpgrade(m10, pinParam);
        if (savedPin && (!pinParam || !tpCheck.ok)) {
          if (pinParam) recordAuthFail(dlRlKey);
          return sendJson(res, 403, { ok: false, code: "PIN_REQUIRED", error: "डाउनलोड पडताळणी जुळली नाही." });
        }
        if (tpCheck.upgraded) await saveDb();
        if (savedPin) clearAuthFail(dlRlKey);
        grantedRole = "customer"; grantedSub = ord.token || m10 || "";
      }
      const signedUrl = signMediaUrl(ord.id, kind, grantedRole, grantedSub);
      return sendJson(res, 200, { ok: true, url: signedUrl, expiresIn: Math.ceil(getMediaUrlTtlMs() / 1000) });
    }

    if (req.method === "GET" && u.pathname === "/api/order-result") {
      const id = String(u.searchParams.get("id") || "");
      const kind = String(u.searchParams.get("kind") || "ready");
      const q = String(u.searchParams.get("q") || "").trim().toUpperCase().replace(/^#/, "");
      const pinParam = String(u.searchParams.get("pin") || "").trim();
      const sigParam = String(u.searchParams.get("sig") || "").trim();
      const expParam = String(u.searchParams.get("exp") || "").trim();
      const roleParam = String(u.searchParams.get("role") || "").trim();
      const subParam = String(u.searchParams.get("sub") || "").trim();
      const digits = q.replace(/\D/g, "").slice(-10);
      const allO = [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])];
      const ord = allO.find((o) => o.id === id);
      const targetFile = kind === "proof" ? ord?.submissionProof : (kind === "challan" ? ord?.govtChallan : ord?.readyFile);
      if (!ord || !targetFile) {
        return sendJson(res, 404, { ok: false, error: "तयार फाईल अद्याप उपलब्ध नाही." });
      }
      if (targetFile.scanStatus === "quarantined") {
        return sendJson(res, 423, { ok: false, code: "FILE_QUARANTINED", error: "ही फाईल सध्या सुरक्षा स्कॅन (Quarantine) मध्ये आहे — पास झाल्यावरच डाउनलोड होईल." });
      }
      if (targetFile.scanStatus === "blocked") {
        return sendJson(res, 422, { ok: false, code: "MALWARE_BLOCKED", error: "सुरक्षा स्कॅनमध्ये त्रुटी आढळल्याने ही फाईल ब्लॉक केली आहे." });
      }
      if (!targetFile.dataUrl) {
        return sendJson(res, 404, { ok: false, error: "तयार फाईल अद्याप उपलब्ध नाही." });
      }
      if (kind === "ready" && Number(ord.dueAmt) > 0) {
        return sendJson(res, 402, { ok: false, dueAmt: Number(ord.dueAmt), error: `⚠️ PDF डाउनलोड करण्यासाठी बाकी रक्कम ₹${Number(ord.dueAmt)} भरा.` });
      }
      let authorized = false;
      const bearer = extractBearerToken(req);
      if (sigParam || expParam) {
        const sv = verifyMediaSignature(ord.id, kind, roleParam, subParam, expParam, sigParam);
        if (!sv.ok) {
          return sendJson(res, sv.expired ? 401 : 403, {
            ok: false,
            expired: !!sv.expired,
            code: sv.code,
            error: sv.expired ? "मीडिया लिंकची मुदत संपली — कृपया रिफ्रेश करा." : "अवैध मीडिया स्वाक्षरी."
          });
        }
        const m10 = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
        const ownerOk = roleParam === "admin"
          || (roleParam === "agent" && String(ord.agentCode || "").toUpperCase() === subParam.toUpperCase())
          || (roleParam === "customer" && (String(ord.token || "").toUpperCase() === subParam.toUpperCase() || (m10 && subParam === m10)));
        if (!ownerOk) return sendJson(res, 403, { ok: false, code: "FORBIDDEN", error: "ही फाईल पाहण्याची परवानगी नाही." });
        authorized = true;
      } else if (bearer) {
        const av = verifyAuthAccessToken(bearer);
        if (!av.ok) return sendJson(res, 401, { ok: false, code: av.code || "UNAUTHENTICATED", error: av.expired ? "सत्र संपले." : "अवैध टोकन." });
        if (av.payload.role === "admin" || (av.payload.role === "agent" && String(ord.agentCode || "").toUpperCase() === String(av.payload.sub || "").toUpperCase())) {
          authorized = true;
        } else {
          return sendJson(res, 403, { ok: false, code: "FORBIDDEN", error: "ही फाईल पाहण्याची परवानगी नाही (Forbidden)." });
        }
      }
      if (!authorized) {
        const m10 = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
        const savedPin = (m10.length === 10 && DB.trackPins) ? String(DB.trackPins[m10] || "") : "";
        const dlRlKey = `dl:${getClientIp(req)}:${m10 || ord.id}`;
        if (savedPin) {
          const rl = checkAuthRateLimit(dlRlKey, 8);
          if (!rl.ok) return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: rl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा Track PIN! कृपया ${rl.mins} मिनिटांनी प्रयत्न करा.` });
        }
        const okAuth = (q && String(ord.token || "").toUpperCase() === q) || (digits.length === 10 && String(ord.mobile || "").endsWith(digits));
        const tpCheck = savedPin ? verifyTrackPinAndUpgrade(m10, pinParam) : { ok: true, upgraded: false };
        if (!okAuth || (savedPin && !tpCheck.ok)) {
          if (savedPin && pinParam) recordAuthFail(dlRlKey);
          return sendJson(res, 403, { ok: false, error: "डाउनलोड पडताळणी जुळली नाही." });
        }
        if (tpCheck.upgraded) await saveDb();
        if (savedPin) clearAuthFail(dlRlKey);
      }
      const b64Part = String(targetFile.dataUrl).split(",")[1] || "";
      const buf = Buffer.from(b64Part, "base64");
      const safeName = sanitizeDlFilename(ord, targetFile.name, targetFile.mime);
      const rawMime = String(targetFile.mime || "").toLowerCase().trim();
      const safeMime = SAFE_DL_MIMES.has(rawMime) ? rawMime : "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": safeMime,
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "private, no-store, no-cache, must-revalidate",
        "X-Content-Type-Options": "nosniff",
        "Content-Length": buf.length
      });
      return res.end(buf);
    }

    if (req.method === "POST" && u.pathname === "/api/pay-due") {
      const body = await readJsonBody(req);
      const ord = ORDERS.find((o) => o.id === body.id);
      if (!ord || !(Number(ord.dueAmt) > 0)) return sendJson(res, 404, { ok: false, error: "कोणतीही बाकी रक्कम प्रलंबित नाही." });
      const amt = Number(ord.dueAmt);
      const dueIdemKey = String(body.clientOrderId || req.headers["x-idempotency-key"] || "").trim();
      const idem = claimIdempotencyKey(dueIdemKey, { kind: "due", customer: ord.mobile || "", orderRef: ord.id, amount: amt, currency: "INR" });
      if (!idem.ok) {
        if (idem.conflict) return sendJson(res, 422, { ok: false, conflict: true, error: "बाकी रक्कम तपशील जुळत नाही." });
        return sendJson(res, 409, { ok: false, duplicate: true, idempotentReplay: idem.existing?.state === "done", token: ord.token, cleared: amt, error: "बाकी रक्कम आधीच जमा झाली आहे." });
      }
      try {
        const payCheck = await verifyIncomingOrderPayment(body, amt, getRzpCreds());
        if (!payCheck.ok) { finishIdempotencyKey(idem.key, false); return sendJson(res, payCheck.status || 400, { ok: false, error: payCheck.error }); }
        if (payCheck.matchedRx) payCheck.matchedRx.usedByOrder = `${ord.token}_DUE`;
        ord.dueAmt = 0;
        if (payCheck.utrClean) ord.dueUtr = payCheck.utrClean;
        applyMonotonicPayState(ord, payCheck.paymentStatus || (payCheck.razorpayVerified ? "captured" : "pending_verification"));
        ord.statusNote = `✅ बाकी रक्कम ₹${amt} जमा — PDF डाउनलोड अनलॉक!`;
        appendAudit(ord, "Customer", `बाकी रक्कम ₹${amt} भरली (${payCheck.payMethod})`);
        finishIdempotencyKey(idem.key, true, ord.token, { bindingHash: idem.bindingHash, orderId: ord.id, paymentStatus: ord.paymentStatus || "" });
        await saveDb();
        notifyOwnerText(`Due Cleared #${ord.token}`, `🔓 बाकी रक्कम ₹${amt} जमा! #${ord.token} PDF अनलॉक झाले.`).catch(() => {});
        return sendJson(res, 200, { ok: true, cleared: amt, paymentStatus: ord.paymentStatus || "captured" });
      } catch (e) {
        finishIdempotencyKey(idem.key, false);
        throw e;
      }
    }

    if (req.method === "GET" && u.pathname === "/api/checkout/reconcile") {
      const clientOrderId = String(u.searchParams.get("clientOrderId") || "").trim().slice(0, 80);
      const qOrderId = String(u.searchParams.get("orderId") || "").trim().slice(0, 80);
      const qPayId = String(u.searchParams.get("paymentId") || "").trim().slice(0, 80);
      const rec = (clientOrderId && DB.rzpCheckouts?.[clientOrderId])
        || (qOrderId && Object.values(DB.rzpCheckouts || {}).find((x) => x && x.rzpOrderId === qOrderId))
        || null;
      const rzpOrderId = qOrderId || rec?.rzpOrderId || "";
      const existingOrd = ORDERS.find((o) =>
        (clientOrderId && o.clientOrderId === clientOrderId)
        || (rzpOrderId && o.razorpayOrderId === rzpOrderId)
        || (qPayId && o.razorpayPaymentId === qPayId)
      );
      const idemRec = clientOrderId ? DB.idempotencyKeys?.[clientOrderId] : null;
      const rzp = getRzpCreds();
      let providerState = null;
      if (rzp.enabled && rzpOrderId) {
        providerState = await reconcileRzpOrderState(rzpOrderId);
      } else if (rzp.enabled && qPayId) {
        try {
          const p = await rzpRequest("GET", `/v1/payments/${encodeURIComponent(qPayId)}`);
          if (p && p.id) {
            const st = String(p.status || "").toLowerCase();
            if (existingOrd) applyMonotonicPayState(existingOrd, st);
            providerState = {
              ok: true,
              rzpOrderId: p.order_id || rzpOrderId,
              paymentId: p.id,
              paymentStatus: st,
              alreadyPaid: st === "captured"
            };
          }
        } catch {}
      }
      if (providerState?.ok) await saveDb();
      const candStates = [existingOrd?.paymentStatus, rec?.paymentStatus, providerState?.paymentStatus].filter(Boolean);
      candStates.sort((a, b) => (PAY_STATE_RANK[String(b).toLowerCase()] || 0) - (PAY_STATE_RANK[String(a).toLowerCase()] || 0));
      const mergedPayStatus = candStates[0] || "";
      return sendJson(res, 200, {
        ok: true,
        found: !!(rec || existingOrd || providerState?.ok || idemRec),
        rzpOrderId: providerState?.rzpOrderId || rzpOrderId || "",
        paymentId: providerState?.paymentId || existingOrd?.razorpayPaymentId || rec?.paymentId || qPayId || "",
        paymentStatus: mergedPayStatus,
        alreadyPaid: !!(providerState?.alreadyPaid || mergedPayStatus === "captured"),
        orderSubmitted: !!(existingOrd || (idemRec && idemRec.state === "done")),
        token: existingOrd?.token || idemRec?.token || "",
        orderId: existingOrd?.id || idemRec?.orderId || ""
      });
    }

    if (req.method === "POST" && u.pathname === "/api/create-razorpay-order") {
      const body = await readJsonBody(req, 64 * 1024);
      const cardsNow = getEffectiveCards();
      let amt = 0;
      let bindKind = "order";
      let bindOrderRef = "";
      let bindCustomer = String(body.buyerMobile || body.mobile || "").replace(/\D/g, "").slice(-10);
      if (body.dueOrderId) {
        const eo = ORDERS.find((x) => x.id === body.dueOrderId && Number(x.dueAmt) > 0);
        if (!eo) return sendJson(res, 404, { ok: false, error: "बाकी रक्कम सापडली नाही" });
        amt = Number(eo.dueAmt);
        bindKind = "due"; bindOrderRef = eo.id; bindCustomer = bindCustomer || String(eo.mobile || "");
      } else if (body.extraOrderId) {
        const eo = ORDERS.find((x) => x.id === body.extraOrderId && Number(x.extraFeeReq) > 0);
        if (!eo) return sendJson(res, 404, { ok: false, error: "अतिरिक्त फी रिक्वेस्ट सापडली नाही" });
        amt = Number(eo.extraFeeReq);
        bindKind = "extra"; bindOrderRef = eo.id; bindCustomer = bindCustomer || String(eo.mobile || "");
      } else if (Array.isArray(body.cartItems) && body.cartItems.length) {
        let baseTot = 0;
        const refParts = [];
        for (const ci of body.cartItems.slice(0, 12)) {
          const c = cardsNow.find((x) => x.id === ci.cardType);
          if (!c) return sendJson(res, 400, { ok: false, error: "अवैध सेवा निवडली आहे." });
          const s = Array.isArray(c.subOpts) && ci.subOptId ? c.subOpts.find((x) => x.sid === ci.subOptId) : null;
          baseTot += Number((s && s.rate != null) ? s.rate : c.rate) || 0;
          refParts.push(`${c.id}:${s ? s.sid : ""}`);
        }
        amt = computeOrderRateWithCoupon(cardsNow[0], null, body.couponCode, bindCustomer, baseTot).finalRate;
        bindKind = "cart"; bindOrderRef = refParts.join(",");
      } else if (body.cardType === "scan_print") {
        const spChk = validateScanPrintSpec(body.details?.printSpec);
        if (!spChk.ok) return sendJson(res, 400, { ok: false, error: spChk.error });
        amt = spChk.rate;
        bindKind = "scan_print"; bindOrderRef = `scan_print:${amt}`;
      } else {
        const card = cardsNow.find((c) => c.id === body.cardType);
        if (!card) return sendJson(res, 400, { ok: false, error: "अवैध सेवा निवडली आहे." });
        const sub = Array.isArray(card.subOpts) && body.subOptId ? card.subOpts.find((s) => s.sid === body.subOptId) : null;
        amt = computeOrderRateWithCoupon(card, sub, body.couponCode, bindCustomer, null, !!body.useLoyalty).finalRate;
        if (body.isUrgent) amt += (Number(DB.meta.expressFee) || 20);
        if (body.advanceMode && amt >= 150) amt = Math.ceil(amt / 2);
        bindOrderRef = `${card.id}:${sub ? sub.sid : ""}:${body.isUrgent ? 1 : 0}:${body.advanceMode ? 1 : 0}`;
      }
      if (!Number.isFinite(amt) || amt <= 0) return sendJson(res, 400, { ok: false, error: "अवैध रक्कम (₹0 किंवा ऋण रक्कम स्वीकारली जात नाही)." });
      const rzp = getRzpCreds();
      if (!rzp.enabled) return sendJson(res, 200, { ok: true, manualMode: true, amount: amt });
      const reqKey = String(body.clientOrderId || req.headers["x-idempotency-key"] || "").trim().slice(0, 80);
      const bindingHash = computeCheckoutBindingHash({ kind: bindKind, customer: bindCustomer, orderRef: bindOrderRef, amount: amt, currency: "INR" });
      if (!DB.rzpCheckouts || typeof DB.rzpCheckouts !== "object") DB.rzpCheckouts = {};
      if (Object.keys(DB.rzpCheckouts).length > 400) {
        const cut = Date.now() - 24 * 60 * 60 * 1000;
        for (const [k, v] of Object.entries(DB.rzpCheckouts)) {
          if (!v || Number(v.ts || 0) < cut) delete DB.rzpCheckouts[k];
        }
      }
      const existingRec = reqKey ? DB.rzpCheckouts[reqKey] : null;
      if (existingRec) {
        if (existingRec.bindingHash && existingRec.bindingHash !== bindingHash) {
          return sendJson(res, 422, { ok: false, conflict: true, error: "पेमेंट तपशील / रक्कम बदलली आहे. कृपया नवीन चेकआउट प्रयत्न सुरू करा." });
        }
        if (existingRec.inFlight) {
          return sendJson(res, 409, { ok: false, inFlight: true, error: "पेमेंट प्रक्रिया सुरू आहे, कृपया थोडा वेळ थांबा." });
        }
        if (existingRec.rzpOrderId) {
          const recon = await reconcileRzpOrderState(existingRec.rzpOrderId);
          if (recon.ok && recon.alreadyPaid) {
            await saveDb();
            return sendJson(res, 200, {
              ok: true, recovered: true, alreadyPaid: true,
              orderId: existingRec.rzpOrderId, paymentId: recon.paymentId, paymentStatus: recon.paymentStatus,
              amount: amt * 100, keyId: rzp.id
            });
          }
          return sendJson(res, 200, {
            ok: true, reused: true, orderId: existingRec.rzpOrderId,
            amount: amt * 100, keyId: rzp.id
          });
        }
      }
      const detReceipt = reqKey
        ? `pos_${crypto.createHash("sha256").update(reqKey).digest("hex").slice(0, 24)}`
        : `pos_${Date.now()}`;
      if (reqKey) {
        DB.rzpCheckouts[reqKey] = {
          key: reqKey, bindingHash, amount: amt, currency: "INR", receipt: detReceipt,
          inFlight: true, paymentStatus: "created", ts: Date.now()
        };
      }
      let rzpOrder = null;
      try {
        rzpOrder = await rzpRequest(
          "POST",
          "/v1/orders",
          { amount: Math.round(amt * 100), currency: "INR", receipt: detReceipt },
          reqKey ? { "X-Idempotency-Key": reqKey } : {}
        );
      } catch (err) {
        // Ambiguous timeout / network drop: query provider by deterministic receipt before failing or creating a second order (skip if client disconnected)
        const wasClientAbort = !!getRequestAbortSignal()?.reason?.isClientAbort;
        if (!wasClientAbort && err && (err.isTimeout || err.code === "ECONNRESET" || err.code === "ETIMEDOUT" || err.code === "REQUEST_DEADLINE_EXCEEDED")) {
          try {
            const list = await rzpRequest("GET", `/v1/orders?receipt=${encodeURIComponent(detReceipt)}&count=1`, null, { _bypassRequestDeadline: true }, 1500);
            const found = Array.isArray(list?.items) ? list.items[0] : null;
            if (found && found.id) {
              rzpOrder = found;
            }
          } catch {}
        }
        if (!rzpOrder || !rzpOrder.id) {
          if (reqKey && DB.rzpCheckouts[reqKey]) DB.rzpCheckouts[reqKey].inFlight = false;
          return sendJson(res, 504, {
            ok: false,
            ambiguousTimeout: true,
            clientOrderId: reqKey,
            error: "पेमेंट गेटवे प्रतिसाद विलंबाने आला. कृपया 'Verify / Retry' दाबून विद्यमान पेमेंट स्थिती तपासा."
          });
        }
      } finally {
        if (reqKey && DB.rzpCheckouts[reqKey]) DB.rzpCheckouts[reqKey].inFlight = false;
      }
      if (rzpOrder && rzpOrder.id) {
        if (PENDING_RZP_ORDERS.size > 400) {
          const cutoff = Date.now() - 2 * 60 * 60 * 1000;
          for (const [k, v] of PENDING_RZP_ORDERS.entries()) {
            if (v.ts < cutoff) PENDING_RZP_ORDERS.delete(k);
          }
        }
        PENDING_RZP_ORDERS.set(String(rzpOrder.id), { amount: amt, currency: "INR", ts: Date.now() });
        if (reqKey && DB.rzpCheckouts[reqKey]) {
          DB.rzpCheckouts[reqKey].rzpOrderId = String(rzpOrder.id);
          await saveDb();
        }
      }
      if (!(rzpOrder && rzpOrder.id)) {
        const upStatus = Number(rzpOrder?._httpStatus || 0);
        const failStatus = upStatus >= 500 ? 503 : (upStatus >= 400 ? 502 : 502);
        return sendJson(res, failStatus, {
          ok: false,
          upstreamStatus: upStatus || 0,
          error: rzpOrder?.error?.description || "ऑनलाईन पेमेंट गेटवे तात्पुरते अनुपलब्ध आहे — कृपया UPI QR किंवा रोख पर्याय वापरा."
        });
      }
      return sendJson(res, 200, {
        ok: true,
        orderId: rzpOrder.id,
        amount: rzpOrder.amount,
        keyId: rzp.id,
        error: ""
      });
    }

    if (req.method === "POST" && u.pathname === "/api/submit-order") {
      const rawBody = await readJsonBody(req);
      const botChk = checkBotShield(req, rawBody, "submit_order");
      if (!botChk.ok) return sendJson(res, botChk.status, { ok: false, code: botChk.code, ...(botChk.challenge ? { challenge: botChk.challenge } : {}), error: botChk.error });
      const body = pickAllowedFields(rawBody, ROLE_FIELD_PERMISSIONS.public.writableOrder);
      const bearerOpt = extractBearerToken(req);
      if (bearerOpt) {
        const avOpt = verifyAuthAccessToken(bearerOpt);
        if (avOpt.ok && avOpt.payload.role === "agent") {
          const wantedAg = String(body.agentCode || "").trim().toUpperCase();
          const authedAg = String(avOpt.payload.sub || "").trim().toUpperCase();
          if (wantedAg && wantedAg !== authedAg) {
            return sendJson(res, 403, { ok: false, code: "FORBIDDEN", error: "दुसऱ्या एजंटच्या नावावर ऑर्डर नोंदवता येत नाही." });
          }
          body.agentCode = authedAg;
        }
      }
      const isScanPrint = body.cardType === "scan_print";
      const cardsNow = getEffectiveCards();
      const card = isScanPrint
        ? { id: "scan_print", lbl: "🖨️ झटपट प्रिंट / झेरॉक्स", rate: Number(DB.meta.printBwRate) || 2 }
        : cardsNow.find((c) => c.id === body.cardType);
      if (!card) return sendJson(res, 400, { ok: false, error: "अवैध सेवा निवडली आहे." });
      const sub = !isScanPrint && Array.isArray(card.subOpts) && body.subOptId ? card.subOpts.find((s) => s.sid === body.subOptId) : null;
      let effRate = 0, baseRate = 0, discount = 0, couponCode = "", calcRefMob = "", calcLoyaltyUsed = 0;
      if (isScanPrint) {
        const spChk = validateScanPrintSpec(body.details?.printSpec);
        if (!spChk.ok) return sendJson(res, 400, { ok: false, error: spChk.error });
        effRate = spChk.rate;
        baseRate = effRate;
      } else {
        const calc = computeOrderRateWithCoupon(card, sub, body.couponCode, body.mobile || "", null, !!body.useLoyalty);
        if (calc.baseRate <= 0) {
          return sendJson(res, 400, { ok: false, error: "या सेवेचा दर अद्याप केंद्राकडून सेट केलेला नाही. कृपया दर सेट झाल्यानंतर प्रयत्न करा किंवा केंद्राशी संपर्क साधा." });
        }
        const isUrg = !!body.isUrgent;
        const expAdd = isUrg ? (Number(DB.meta.expressFee) || 20) : 0;
        effRate = calc.finalRate + expAdd;
        baseRate = calc.baseRate; discount = calc.discount; couponCode = calc.couponCode;
        calcRefMob = calc.refMob || ""; calcLoyaltyUsed = calc.loyaltyUsed || 0;
      }
      const isUrg = !isScanPrint && !!body.isUrgent;
      const advMode = !isScanPrint && !!body.advanceMode && effRate >= 150;
      const payAmtNow = advMode ? Math.ceil(effRate / 2) : effRate;
      const dueLater = (isScanPrint && body.payMethod === "cash_counter") ? effRate : (advMode ? (effRate - payAmtNow) : 0);
      const mob = String(body.mobile || "").replace(/\D/g, "").slice(-10);
      const reqIdemKey = String(body.clientOrderId || req.headers["x-idempotency-key"] || "").trim();
      const idem = claimIdempotencyKey(reqIdemKey, {
        kind: isScanPrint ? "scan_print" : "order",
        customer: mob,
        orderRef: `${card.id}:${sub ? sub.sid : ""}:${isUrg ? 1 : 0}:${advMode ? 1 : 0}`,
        amount: payAmtNow,
        currency: "INR"
      });
      if (!idem.ok) {
        if (idem.conflict) {
          return sendJson(res, 422, { ok: false, conflict: true, error: "ऑर्डर रक्कम किंवा ग्राहक तपशील जुन्या Idempotency Key शी जुळत नाही." });
        }
        const tokTxt = idem.existing?.token ? ` (#${idem.existing.token})` : "";
        return sendJson(res, 409, {
          ok: false,
          duplicate: true,
          idempotentReplay: idem.existing?.state === "done",
          inProgress: idem.existing?.state === "pending",
          token: idem.existing?.token || "",
          id: idem.existing?.orderId || "",
          paymentStatus: idem.existing?.paymentStatus || "",
          error: `ही ऑर्डर आधीच नोंदवली गेली आहे${tokTxt}.`
        });
      }
      const sendErr = (st, obj) => { finishIdempotencyKey(idem.key, false); return sendJson(res, st, obj); };
      try {
      const mode = body.requestMode === "no_pdf" ? "no_pdf" : "pdf";
      const rawAtts = Array.isArray(body.attachments) ? body.attachments.slice(0, isScanPrint ? 10 : 8) : [];
      const atts = [];
      for (const a of rawAtts) {
        if (!a || !a.dataUrl) continue;
        const fv = validateUploadDataUrl(a.dataUrl, a.mime || "");
        if (!fv.ok) return sendErr(400, { ok: false, error: fv.error });
        atts.push(pickAttachmentFields(a, fv.mime));
      }
      if (body.dataUrl) {
        const dv = validateUploadDataUrl(body.dataUrl, body.mime || "");
        if (!dv.ok) return sendErr(400, { ok: false, error: dv.error });
      }
      if (body.payProofUrl) {
        const pv = validateUploadDataUrl(body.payProofUrl, "", MAX_UPLOAD_BYTES, { fileName: "pay_proof" });
        if (!pv.ok) return sendErr(400, { ok: false, code: pv.malwareBlocked ? "MALWARE_BLOCKED" : "INVALID_UPLOAD", error: pv.error });
      }
      const firstDataUrl = body.dataUrl || (atts[0]?.dataUrl || "");
      const rzp = getRzpCreds();
      if (!body.customerName || mob.length !== 10 || (mode === "pdf" && !firstDataUrl)) {
        return sendErr(400, { ok: false, error: "नाव, १० अंकी WhatsApp क्र. व PDF/तपशील आवश्यक आहे." });
      }
      const payCheck = (isScanPrint && body.payMethod === "cash_counter")
        ? { ok: true, razorpayVerified: false, paymentStatus: "created", upiAutoVerified: false, upiMismatchWarning: false, payMethod: "CounterCash", payProofUrl: "", payProofHash: "", utrClean: "", rzpPayId: "", matchedRx: null }
        : await verifyIncomingOrderPayment(body, payAmtNow, rzp);
      if (!payCheck.ok) {
        return sendErr(payCheck.status || 400, { ok: false, error: payCheck.error });
      }
      const agCode = String(body.agentCode || "").trim().toUpperCase();
      const agObj = agCode && Array.isArray(DB.agents) ? DB.agents.find((a) => String(a.code || "").toUpperCase() === agCode) : null;
      const agentComm = agObj ? Math.round(effRate * ((Number(agObj.commissionPct) || 10) / 100)) : 0;
      const token = genWebToken();
      if (payCheck.matchedRx) payCheck.matchedRx.usedByOrder = token;
      const payStatusNow = payCheck.paymentStatus || (payCheck.razorpayVerified ? "captured" : "pending_verification");
      const order = {
        id: "web_" + Date.now(),
        token,
        clientOrderId: idem.key || "",
        razorpayOrderId: String(body.razorpayOrderId || "").trim(),
        paymentStatus: payStatusNow,
        requestMode: mode,
        cardType: card.id,
        subOptId: sub ? sub.sid : "",
        cardLabel: sub ? `${card.lbl} — ${sub.lbl}` : card.lbl,
        rate: effRate,
        baseRate,
        discount,
        couponCode,
        agentCode: agObj ? agObj.code : agCode,
        agentName: agObj ? agObj.name : "",
        agentComm,
        customerName: String(body.customerName).trim(),
        mobile: mob,
        password: String(body.password || "").trim(),
        payMethod: payCheck.payMethod,
        utr: payCheck.utrClean || String(body.utr || "").trim(),
        payProofUrl: payCheck.payProofUrl,
        payProofHash: payCheck.payProofHash,
        razorpayVerified: payCheck.razorpayVerified,
        upiAutoVerified: payCheck.upiAutoVerified,
        upiMismatchWarning: payCheck.upiMismatchWarning,
        upiMatchedBank: payCheck.matchedRx ? (payCheck.matchedRx.sender || payCheck.matchedRx.pkg || "Bank UPI") : "",
        razorpayPaymentId: payCheck.rzpPayId,
        fileName: String(body.fileName || atts[0]?.name || (mode === "no_pdf" ? "No-PDF Online Request" : `${card.id}.pdf`)),
        mime: String(body.mime || atts[0]?.mime || ""),
        dataUrl: firstDataUrl,
        attachments: atts,
        details: sanitizeOrderDetails(body.details),
        visitSlot: String(body.visitSlot || "").trim().slice(0, 60),
        deliveryMode: String(body.deliveryMode || "").trim().slice(0, 60),
        expectedReadyStr: computeExpectedReadyStr(card.id, mode, isUrg),
        isUrgent: isUrg,
        advanceMode: advMode,
        dueAmt: dueLater,
        comboSteps: defaultComboSteps(card.id),
        auditLog: [{ at: Date.now(), by: "Customer", action: `वेब ऑर्डर नोंदवली (#${token} • ₹${effRate}${advMode ? `, Advance ₹${payAmtNow}` : ""})` }],
        status: "Pending",
        ts: Date.now()
      };
      ORDERS.unshift(order);
      saveDocsToVault(mob, atts);
      if (couponCode) recordCouponUsage(mob, couponCode, calcRefMob);
      if (calcRefMob) DB.refCredits[calcRefMob] = (Number(DB.refCredits[calcRefMob]) || 0) + 20;
      if (calcLoyaltyUsed > 0 && mob.length === 10 && DB.loyaltyPoints) {
        DB.loyaltyPoints[mob] = Math.max(0, (Number(DB.loyaltyPoints[mob]) || 0) - calcLoyaltyUsed);
      }
      finishIdempotencyKey(idem.key, true, token, { bindingHash: idem.bindingHash, orderId: order.id, paymentStatus: order.paymentStatus });
      if (idem.key && DB.rzpCheckouts?.[idem.key]) DB.rzpCheckouts[idem.key].submittedToken = token;
      await saveDb();
      notifyOwnerWhatsApp(order).catch(() => {});
      const base = getPortalBaseUrl(req);
      const trackUrl = base ? `${base}/track?q=${encodeURIComponent(token)}` : `/track?q=${encodeURIComponent(token)}`;
      sendCustomerWa(mob, `नमस्कार ${order.customerName}, *${DB.meta.shop || SHOP_NAME}* कडे तुमचा *${order.cardLabel}* अर्ज (#${token}, ₹${order.rate}) नोंदवला गेला आहे ✅.\n🔍 थेट स्टेटस व PDF डाउनलोड लिंक:\n${trackUrl}`).catch(() => {});
      return sendJson(res, 200, { ok: true, token, id: order.id, paymentStatus: order.paymentStatus });
      } catch (innerErr) {
        finishIdempotencyKey(idem.key, false);
        throw innerErr;
      }
    }

    if (req.method === "POST" && u.pathname === "/api/submit-cart") {
      const rawCartBody = await readJsonBody(req);
      const body = pickAllowedFields(rawCartBody, ROLE_FIELD_PERMISSIONS.public.writableCart);
      const items = (Array.isArray(body.items) ? body.items.slice(0, 12) : []).map((it) => pickAllowedFields(it, ROLE_FIELD_PERMISSIONS.public.writableCartItem));
      if (!items.length) return sendJson(res, 400, { ok: false, error: "कार्ट रिकामा आहे." });
      const cardsNow = getEffectiveCards();
      let baseTot = 0;
      const cartRefs = [];
      for (const it of items) {
        const c = cardsNow.find((x) => x.id === it.cardType);
        if (!c) return sendJson(res, 400, { ok: false, error: "कार्टमध्ये अवैध सेवा आहे." });
        const sb = Array.isArray(c.subOpts) && it.subOptId ? c.subOpts.find((x) => x.sid === it.subOptId) : null;
        const itemRate = Number((sb && sb.rate != null) ? sb.rate : c.rate) || 0;
        if (itemRate <= 0) return sendJson(res, 400, { ok: false, error: `“${c.lbl || c.id}” या सेवेचा दर अद्याप सेट केलेला नाही.` });
        baseTot += itemRate;
        cartRefs.push(`${c.id}:${sb ? sb.sid : ""}`);
      }
      const firstCartMob = String(items[0]?.mobile || "").replace(/\D/g, "").slice(-10);
      const calc = computeOrderRateWithCoupon(cardsNow[0], null, body.couponCode, firstCartMob, baseTot);
      const cartIdemKey = String(body.clientOrderId || req.headers["x-idempotency-key"] || "").trim();
      const idem = claimIdempotencyKey(cartIdemKey, {
        kind: "cart",
        customer: firstCartMob,
        orderRef: cartRefs.join(","),
        amount: calc.finalRate,
        currency: "INR"
      });
      if (!idem.ok) {
        if (idem.conflict) {
          return sendJson(res, 422, { ok: false, conflict: true, error: "कार्ट तपशील किंवा रक्कम Idempotency Key शी जुळत नाही." });
        }
        const tokTxt = idem.existing?.token ? ` (#${idem.existing.token})` : "";
        return sendJson(res, 409, {
          ok: false,
          duplicate: true,
          idempotentReplay: idem.existing?.state === "done",
          inProgress: idem.existing?.state === "pending",
          token: idem.existing?.token || "",
          id: idem.existing?.orderId || "",
          paymentStatus: idem.existing?.paymentStatus || "",
          error: `ही कार्ट ऑर्डर आधीच नोंदवली गेली आहे${tokTxt}.`
        });
      }
      const sendCartErr = (st, obj) => { finishIdempotencyKey(idem.key, false); return sendJson(res, st, obj); };
      try {
      for (const it of items) {
        if (it.dataUrl) {
          const dv = validateUploadDataUrl(it.dataUrl, it.mime || "");
          if (!dv.ok) return sendCartErr(400, { ok: false, error: dv.error });
        }
        const safeItAtts = [];
        if (Array.isArray(it.attachments)) {
          for (const a of it.attachments.slice(0, 8)) {
            if (!a || !a.dataUrl) continue;
            const fv = validateUploadDataUrl(a.dataUrl, a.mime || "");
            if (!fv.ok) return sendCartErr(400, { ok: false, error: fv.error });
            safeItAtts.push(pickAttachmentFields(a, fv.mime));
          }
        }
        it._safeAttachments = safeItAtts;
      }
      const rzp = getRzpCreds();
      const payCheck = await verifyIncomingOrderPayment(body, calc.finalRate, rzp);
      if (!payCheck.ok) {
        return sendCartErr(payCheck.status || 400, { ok: false, error: payCheck.error });
      }
      const agCode = String(body.agentCode || "").trim().toUpperCase();
      const agObj = agCode && Array.isArray(DB.agents) ? DB.agents.find((a) => String(a.code || "").toUpperCase() === agCode) : null;
      const cartGroupId = "CART-" + Date.now();
      const cartPayStatus = payCheck.paymentStatus || (payCheck.razorpayVerified ? "captured" : "pending_verification");
      const tokens = [];
      items.forEach((it, idx) => {
        const c = cardsNow.find((x) => x.id === it.cardType) || cardsNow[0];
        const sb = Array.isArray(c.subOpts) && it.subOptId ? c.subOpts.find((x) => x.sid === it.subOptId) : null;
        const itemRate = Number((sb && sb.rate != null) ? sb.rate : c.rate) || 50;
        const mob = String(it.mobile || "").replace(/\D/g, "").slice(-10);
        const token = genWebToken();
        tokens.push(token);
        if (idx === 0 && payCheck.matchedRx) payCheck.matchedRx.usedByOrder = token;
        const atts = Array.isArray(it._safeAttachments) ? it._safeAttachments : [];
        const effRate = idx === 0 ? Math.max(1, itemRate - calc.discount) : itemRate;
        const agentComm = agObj ? Math.round(effRate * ((Number(agObj.commissionPct) || 10) / 100)) : 0;
        ORDERS.unshift({
          id: "web_" + Date.now() + "_" + idx,
          token,
          clientOrderId: idem.key || "",
          razorpayOrderId: String(body.razorpayOrderId || "").trim(),
          paymentStatus: cartPayStatus,
          cartGroupId,
          requestMode: it.requestMode === "no_pdf" ? "no_pdf" : "pdf",
          cardType: c.id,
          subOptId: sb ? sb.sid : "",
          cardLabel: sb ? `${c.lbl} — ${sb.lbl}` : c.lbl,
          rate: effRate,
          baseRate: itemRate,
          discount: idx === 0 ? calc.discount : 0,
          couponCode: idx === 0 ? calc.couponCode : "",
          agentCode: agObj ? agObj.code : agCode,
          agentName: agObj ? agObj.name : "",
          agentComm,
          customerName: String(it.customerName || "ग्राहक").trim(),
          mobile: mob,
          password: String(it.password || "").trim(),
          payMethod: payCheck.payMethod,
          utr: payCheck.utrClean || String(body.utr || "").trim(),
          payProofUrl: payCheck.payProofUrl,
          payProofHash: payCheck.payProofHash,
          razorpayVerified: payCheck.razorpayVerified,
          upiAutoVerified: payCheck.upiAutoVerified,
          upiMismatchWarning: payCheck.upiMismatchWarning,
          upiMatchedBank: payCheck.matchedRx ? (payCheck.matchedRx.sender || payCheck.matchedRx.pkg || "Bank UPI") : "",
          razorpayPaymentId: payCheck.rzpPayId,
          fileName: String(it.fileName || atts[0]?.name || "Cart Order"),
          mime: String(it.mime || atts[0]?.mime || ""),
          dataUrl: String(it.dataUrl || atts[0]?.dataUrl || ""),
          attachments: atts,
          details: sanitizeOrderDetails(it.details),
          visitSlot: String(body.visitSlot || it.visitSlot || "").trim().slice(0, 60),
          deliveryMode: String(body.deliveryMode || it.deliveryMode || "").trim().slice(0, 60),
          expectedReadyStr: computeExpectedReadyStr(c.id, it.requestMode === "no_pdf" ? "no_pdf" : "pdf"),
          status: "Pending",
          ts: Date.now()
        });
        saveDocsToVault(mob, atts);
      });
      const firstMob = String(items[0]?.mobile || "").replace(/\D/g, "").slice(-10);
      if (calc.couponCode) recordCouponUsage(firstMob, calc.couponCode, calc.refMob);
      if (calc.refMob) DB.refCredits[calc.refMob] = (Number(DB.refCredits[calc.refMob]) || 0) + 20;
      if (calc.loyaltyUsed > 0 && firstMob.length === 10 && DB.loyaltyPoints) {
        DB.loyaltyPoints[firstMob] = Math.max(0, (Number(DB.loyaltyPoints[firstMob]) || 0) - calc.loyaltyUsed);
      }
      finishIdempotencyKey(idem.key, true, tokens[0] || "", { bindingHash: idem.bindingHash, orderId: cartGroupId, paymentStatus: cartPayStatus });
      if (idem.key && DB.rzpCheckouts?.[idem.key]) DB.rzpCheckouts[idem.key].submittedToken = tokens[0] || "";
      await saveDb();
      notifyOwnerText(`Cart Order ${tokens.join(", ")}`, `🛒 नवीन कार्ट ऑर्डर (${tokens.length} सेवा, ₹${calc.finalRate})!\nटोकन: ${tokens.join(", ")}\nग्राहक: ${items[0]?.customerName} (${items[0]?.mobile})`).catch(() => {});
      return sendJson(res, 200, { ok: true, tokens, token: tokens[0], cartGroupId, paymentStatus: cartPayStatus });
      } catch (innerErr) {
        finishIdempotencyKey(idem.key, false);
        throw innerErr;
      }
    }

    if (req.method === "POST" && u.pathname === "/api/admin/session") {
      if (IS_PRODUCTION && !SHOP_PIN_HASH && (!SHOP_PIN || SHOP_PIN === "4321") && process.env.ALLOW_DEFAULT_SHOP_PIN !== "1") {
        return sendJson(res, 503, { ok: false, code: "INSECURE_DEFAULT_CONFIG", error: "Production मध्ये डीफॉल्ट PIN '4321' बंद केला आहे. कृपया Render Env मध्ये SHOP_PIN किंवा SHOP_PIN_HASH सेट करा." });
      }
      const body = await readJsonBody(req, 16 * 1024);
      const botChk = checkBotShield(req, body, "admin_login");
      if (!botChk.ok) return sendJson(res, botChk.status, { ok: false, code: botChk.code, ...(botChk.challenge ? { challenge: botChk.challenge } : {}), error: botChk.error });
      const pin = String(body.pin || req.headers["x-shop-pin"] || "").trim();
      const rlKey = `pin:${getClientIp(req)}`;
      const rl = checkAuthRateLimit(rlKey, 6);
      if (!rl.ok) {
        return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: rl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा PIN! कृपया ${rl.mins} मिनिटांनी पुन्हा प्रयत्न करा.` });
      }
      if (!pin || !verifyShopSecret(pin)) {
        recordAuthFail(rlKey);
        return sendJson(res, 401, { ok: false, code: "INVALID_PIN", error: "चुकीचा Shop PIN!" });
      }
      clearAuthFail(rlKey);
      const pv = pinDigest(SHOP_SECRET_REF);
      const acc = signAuthAccessToken("admin", "admin", pv);
      const ref = createRefreshSession("admin", "admin", pv);
      await saveDb();
      return sendJson(res, 200, {
        ok: true,
        accessToken: acc.token,
        expiresIn: acc.expiresIn,
        exp: acc.exp,
        role: "admin",
        subject: "admin",
        defaultPinWarning: !SHOP_PIN_HASH && SHOP_PIN === "4321"
      }, { "Set-Cookie": buildRefreshCookie(req, "parth_admin_rt", ref.cookieVal, ref.maxAgeSec) });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/session/refresh") {
      const cookies = parseCookies(req);
      const rot = rotateRefreshSession(cookies.parth_admin_rt || "", "admin");
      if (!rot.ok) {
        await saveDb();
        return sendJson(res, 401, {
          ok: false,
          code: rot.code || "UNAUTHENTICATED",
          error: "Admin सत्र संपले किंवा अवैध आहे — कृपया पुन्हा लॉगिन करा."
        }, { "Set-Cookie": buildRefreshCookie(req, "parth_admin_rt", "", 0) });
      }
      const acc = signAuthAccessToken("admin", "admin", rot.pinVer);
      await saveDb();
      return sendJson(res, 200, {
        ok: true,
        accessToken: acc.token,
        expiresIn: acc.expiresIn,
        exp: acc.exp,
        role: "admin",
        subject: "admin"
      }, { "Set-Cookie": buildRefreshCookie(req, "parth_admin_rt", rot.cookieVal, rot.maxAgeSec) });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/logout") {
      const cookies = parseCookies(req);
      if (cookies.parth_admin_rt) {
        revokeRefreshSession(cookies.parth_admin_rt);
        await saveDb();
      }
      return sendJson(res, 200, { ok: true }, { "Set-Cookie": buildRefreshCookie(req, "parth_admin_rt", "", 0) });
    }

    const buildAgentPortalData = (ag, uObj = null) => {
      const agCode = String(ag.code || "").toUpperCase();
      const mine = ORDERS.filter((o) => String(o.agentCode || "").toUpperCase() === agCode);
      const payouts = (Array.isArray(DB.agentPayouts) ? DB.agentPayouts : []).filter((p) => p.code === agCode);
      const paidOut = payouts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const commEarned = mine.filter((o) => o.status !== "Rejected").reduce((s, o) => s + (Number(o.agentComm) || Math.round((Number(o.rate) || 0) * ((Number(ag.commissionPct) || 10) / 100))), 0);
      const stats = {
        total: mine.length,
        pending: mine.filter((o) => o.status !== "Done" && o.status !== "Rejected").length,
        done: mine.filter((o) => o.status === "Done").length,
        commission: Math.round(commEarned),
        paidOut: Math.round(paidOut),
        pendingPayout: Math.max(0, Math.round(commEarned - paidOut))
      };
      const pgOrd = paginateArray(mine, uObj, 50, 60);
      const pgPay = paginateArray(payouts, null, 20, 50);
      return {
        agent: { code: ag.code, name: ag.name, mobile: ag.mobile, commissionPct: ag.commissionPct || 10 },
        shop: DB.meta.shop || SHOP_NAME,
        stats,
        payouts: pgPay.items,
        totalCount: pgOrd.totalCount,
        offset: pgOrd.offset,
        limit: pgOrd.limit,
        hasMore: pgOrd.hasMore,
        nextOffset: pgOrd.nextOffset,
        orders: pgOrd.items.map((o) => ({
          id: o.id, token: o.token, cardLabel: o.cardLabel, rate: o.rate,
          customerName: o.customerName, mobile: o.mobile, status: o.status, statusNote: o.statusNote || "",
          agentComm: o.agentComm || 0, hasReadyPdf: !!(o.readyFile && o.readyFile.dataUrl),
          mediaUrls: buildSignedOrderMediaUrls(o, "agent", agCode), ts: o.ts
        }))
      };
    };

    if (req.method === "GET" && u.pathname === "/api/agent/orders") {
      const bearer = extractBearerToken(req);
      if (!bearer) return sendJson(res, 401, { ok: false, code: "UNAUTHENTICATED", error: "एजंट लॉगिन आवश्यक आहे." });
      const av = verifyAuthAccessToken(bearer);
      if (!av.ok) return sendJson(res, 401, { ok: false, code: av.code || "UNAUTHENTICATED", error: av.expired ? "एजंट सत्र संपले." : "अवैध टोकन." });
      if (av.payload.role !== "agent") return sendJson(res, 403, { ok: false, code: "FORBIDDEN", error: "फक्त एजंट खात्यासाठी (Forbidden)." });
      const ag = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === String(av.payload.sub || "").toUpperCase());
      if (!ag) return sendJson(res, 401, { ok: false, code: "UNAUTHENTICATED", error: "एजंट खाते सापडले नाही." });
      return sendJson(res, 200, { ok: true, role: "agent", subject: ag.code, ...buildAgentPortalData(ag, u) });
    }

    if (req.method === "POST" && u.pathname === "/api/agent/session/refresh") {
      const cookies = parseCookies(req);
      const rot = rotateRefreshSession(cookies.parth_agent_rt || "", "agent");
      if (!rot.ok) {
        await saveDb();
        return sendJson(res, 401, {
          ok: false,
          code: rot.code || "UNAUTHENTICATED",
          error: "एजंट सत्र संपले — कृपया पुन्हा लॉगिन करा."
        }, { "Set-Cookie": buildRefreshCookie(req, "parth_agent_rt", "", 0) });
      }
      const ag = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === String(rot.sub || "").toUpperCase());
      if (!ag) {
        return sendJson(res, 401, { ok: false, code: "UNAUTHENTICATED", error: "एजंट सापडला नाही." }, { "Set-Cookie": buildRefreshCookie(req, "parth_agent_rt", "", 0) });
      }
      const acc = signAuthAccessToken("agent", ag.code, rot.pinVer);
      await saveDb();
      return sendJson(res, 200, {
        ok: true,
        accessToken: acc.token,
        expiresIn: acc.expiresIn,
        exp: acc.exp,
        role: "agent",
        subject: ag.code,
        ...buildAgentPortalData(ag)
      }, { "Set-Cookie": buildRefreshCookie(req, "parth_agent_rt", rot.cookieVal, rot.maxAgeSec) });
    }

    if (req.method === "POST" && u.pathname === "/api/agent/logout") {
      const cookies = parseCookies(req);
      if (cookies.parth_agent_rt) {
        revokeRefreshSession(cookies.parth_agent_rt);
        await saveDb();
      }
      return sendJson(res, 200, { ok: true }, { "Set-Cookie": buildRefreshCookie(req, "parth_agent_rt", "", 0) });
    }

    if (req.method === "POST" && u.pathname === "/api/agent/login") {
      const bearer = extractBearerToken(req);
      if (bearer) {
        const av = verifyAuthAccessToken(bearer);
        if (!av.ok) return sendJson(res, 401, { ok: false, code: av.code || "UNAUTHENTICATED", error: av.expired ? "एजंट सत्र संपले." : "अवैध टोकन." });
        if (av.payload.role !== "agent") return sendJson(res, 403, { ok: false, code: "FORBIDDEN", error: "फक्त एजंट खात्यासाठी." });
        const ag = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === String(av.payload.sub || "").toUpperCase());
        if (!ag) return sendJson(res, 401, { ok: false, code: "UNAUTHENTICATED", error: "एजंट खाते सापडले नाही." });
        return sendJson(res, 200, { ok: true, role: "agent", subject: ag.code, ...buildAgentPortalData(ag) });
      }
      const body = await readJsonBody(req, 16 * 1024);
      const botChk = checkBotShield(req, body, "agent_login");
      if (!botChk.ok) return sendJson(res, botChk.status, { ok: false, code: botChk.code, ...(botChk.challenge ? { challenge: botChk.challenge } : {}), error: botChk.error });
      const code = String(body.code || "").trim().toUpperCase();
      const pin = String(body.pin || "").trim();
      const agRlKey = `ag:${getClientIp(req)}:${code}`;
      const rl = checkAuthRateLimit(agRlKey, 6);
      if (!rl.ok) return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: rl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा एजंट PIN! कृपया ${rl.mins} मिनिटांनी प्रयत्न करा.` });
      const ag = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === code);
      const agCheck = verifyAgentPinAndUpgrade(ag, pin);
      if (!agCheck.ok) {
        recordAuthFail(agRlKey);
        return sendJson(res, 401, { ok: false, code: "INVALID_CREDENTIALS", error: "अवैध एजंट कोड किंवा PIN!" });
      }
      clearAuthFail(agRlKey);
      const pv = pinDigest(getAgentSecret(ag));
      const acc = signAuthAccessToken("agent", ag.code, pv);
      const ref = createRefreshSession("agent", ag.code, pv);
      await saveDb();
      return sendJson(res, 200, {
        ok: true,
        accessToken: acc.token,
        expiresIn: acc.expiresIn,
        exp: acc.exp,
        role: "agent",
        subject: ag.code,
        ...buildAgentPortalData(ag)
      }, { "Set-Cookie": buildRefreshCookie(req, "parth_agent_rt", ref.cookieVal, ref.maxAgeSec) });
    }

    if (req.method === "POST" && u.pathname === "/api/passkeys/register/options") {
      const bearer = extractBearerToken(req);
      const av = bearer ? verifyAuthAccessToken(bearer) : { ok: false };
      if (!av.ok || !["admin", "agent"].includes(av.payload.role)) {
        return sendJson(res, 401, { ok: false, code: "UNAUTHENTICATED", error: "Passkey जोडण्यासाठी आधी लॉगिन करा." });
      }
      const role = av.payload.role;
      const subject = String(av.payload.sub || role).toUpperCase() === "ADMIN" && role === "admin" ? "admin" : String(av.payload.sub || "");
      const { rpId } = normalizeWebAuthnOriginAndRp(req);
      const { challenge, challengeToken } = issueWebAuthnChallenge("reg", role, subject);
      const existingIds = (Array.isArray(DB.passkeys) ? DB.passkeys : [])
        .filter((p) => p && p.role === role && p.subject === subject)
        .map((p) => ({ id: p.credId, type: "public-key" }));
      return sendJson(res, 200, {
        ok: true,
        challengeToken,
        publicKey: {
          challenge,
          rp: { name: DB.meta.shop || SHOP_NAME || "Parth Online Seva", id: rpId },
          user: { id: Buffer.from(`${role}:${subject}`).toString("base64url"), name: `${role}:${subject}`, displayName: subject === "admin" ? "Shop Admin" : `Agent ${subject}` },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
          timeout: 60000,
          excludeCredentials: existingIds
        }
      });
    }

    if (req.method === "POST" && u.pathname === "/api/passkeys/register/finish") {
      const bearer = extractBearerToken(req);
      const av = bearer ? verifyAuthAccessToken(bearer) : { ok: false };
      if (!av.ok || !["admin", "agent"].includes(av.payload.role)) {
        return sendJson(res, 401, { ok: false, code: "UNAUTHENTICATED", error: "Passkey जोडण्यासाठी आधी लॉगिन करा." });
      }
      const body = await readJsonBody(req, 64 * 1024);
      const role = av.payload.role;
      const subject = role === "admin" ? "admin" : String(av.payload.sub || "");
      const cdBuf = Buffer.from(String(body.clientDataJSON || ""), "base64url");
      let cdJson = null;
      try { cdJson = JSON.parse(cdBuf.toString("utf8")); } catch {}
      if (!cdJson || cdJson.type !== "webauthn.create") {
        return sendJson(res, 400, { ok: false, error: "अवैध WebAuthn नोंदणी डेटा." });
      }
      if (!verifyWebAuthnChallenge(body.challengeToken, "reg", role, subject, cdJson.challenge)) {
        return sendJson(res, 403, { ok: false, code: "INVALID_CHALLENGE", error: "Passkey आव्हान कालबाह्य किंवा अवैध आहे." });
      }
      const { rpId, expectedOrigin } = normalizeWebAuthnOriginAndRp(req);
      if (expectedOrigin && cdJson.origin !== expectedOrigin) {
        return sendJson(res, 403, { ok: false, error: "Origin जुळत नाही." });
      }
      const spkiB64 = String(body.publicKeySpki || "").trim();
      const credId = String(body.credId || "").trim();
      if (!credId || !spkiB64) return sendJson(res, 400, { ok: false, error: "Credential ID व Public Key आवश्यक आहे." });
      try {
        crypto.createPublicKey({ key: Buffer.from(spkiB64, "base64"), format: "der", type: "spki" });
      } catch {
        return sendJson(res, 400, { ok: false, error: "अवैध SPKI पब्लिक की." });
      }
      const authBuf = body.authenticatorData ? Buffer.from(String(body.authenticatorData), "base64url") : null;
      if (authBuf && authBuf.length >= 37) {
        const expRpHash = crypto.createHash("sha256").update(rpId).digest();
        if (!crypto.timingSafeEqual(authBuf.subarray(0, 32), expRpHash) || (authBuf[32] & 0x01) === 0) {
          return sendJson(res, 403, { ok: false, error: "Passkey RP ID किंवा User Presence तपासणी फेल." });
        }
      }
      if (!Array.isArray(DB.passkeys)) DB.passkeys = [];
      DB.passkeys = DB.passkeys.filter((p) => p && p.credId !== credId);
      DB.passkeys.push({
        id: "pk_" + crypto.randomBytes(4).toString("hex"),
        credId,
        role,
        subject,
        label: String(body.label || "माझे डिव्हाइस (Passkey)").trim().slice(0, 60),
        spkiB64,
        signCount: Number(body.signCount || 0) || 0,
        createdAt: Date.now()
      });
      const recoveryCodes = generatePasskeyRecoveryCodes(`${role}:${subject}`);
      await saveDb();
      return sendJson(res, 200, { ok: true, recoveryCodes, passkeysCount: DB.passkeys.filter((p) => p.role === role && p.subject === subject).length });
    }

    if (req.method === "POST" && u.pathname === "/api/passkeys/login/options") {
      const body = await readJsonBody(req, 16 * 1024);
      const role = body.role === "agent" ? "agent" : "admin";
      const subject = role === "admin" ? "admin" : String(body.code || "").trim().toUpperCase();
      if (role === "agent" && !subject) return sendJson(res, 400, { ok: false, error: "एजंट कोड आवश्यक आहे." });
      const creds = (Array.isArray(DB.passkeys) ? DB.passkeys : []).filter((p) => p && p.role === role && p.subject === subject);
      if (!creds.length) return sendJson(res, 404, { ok: false, code: "NO_PASSKEYS", error: "या खात्यावर कोणतीही Passkey नोंदवलेली नाही — PIN किंवा रिकव्हरी कोड वापरा." });
      const { rpId } = normalizeWebAuthnOriginAndRp(req);
      const { challenge, challengeToken } = issueWebAuthnChallenge("auth", role, subject);
      return sendJson(res, 200, {
        ok: true,
        challengeToken,
        publicKey: {
          challenge,
          rpId,
          allowCredentials: creds.map((p) => ({ id: p.credId, type: "public-key" })),
          userVerification: "preferred",
          timeout: 60000
        }
      });
    }

    if (req.method === "POST" && u.pathname === "/api/passkeys/login/finish") {
      const body = await readJsonBody(req, 64 * 1024);
      const role = body.role === "agent" ? "agent" : "admin";
      const subject = role === "admin" ? "admin" : String(body.code || "").trim().toUpperCase();
      const credId = String(body.credId || "").trim();
      const pk = (Array.isArray(DB.passkeys) ? DB.passkeys : []).find((p) => p && p.credId === credId && p.role === role && p.subject === subject);
      if (!pk) return sendJson(res, 401, { ok: false, code: "UNKNOWN_PASSKEY", error: "Passkey सापडली नाही." });
      const cdBuf = Buffer.from(String(body.clientDataJSON || ""), "base64url");
      let cdJson = null;
      try { cdJson = JSON.parse(cdBuf.toString("utf8")); } catch {}
      if (!cdJson || cdJson.type !== "webauthn.get" || !verifyWebAuthnChallenge(body.challengeToken, "auth", role, subject, cdJson.challenge)) {
        return sendJson(res, 403, { ok: false, code: "INVALID_CHALLENGE", error: "Passkey लॉगिन आव्हान अवैध आहे." });
      }
      const { rpId, expectedOrigin } = normalizeWebAuthnOriginAndRp(req);
      if (expectedOrigin && cdJson.origin !== expectedOrigin) {
        return sendJson(res, 403, { ok: false, error: "Origin जुळत नाही." });
      }
      const authBuf = Buffer.from(String(body.authenticatorData || ""), "base64url");
      const sigBuf = Buffer.from(String(body.signature || ""), "base64url");
      if (authBuf.length < 37 || !sigBuf.length) return sendJson(res, 400, { ok: false, error: "अपूर्ण Passkey स्वाक्षरी." });
      const expRpHash = crypto.createHash("sha256").update(rpId).digest();
      if (!crypto.timingSafeEqual(authBuf.subarray(0, 32), expRpHash) || (authBuf[32] & 0x01) === 0) {
        return sendJson(res, 403, { ok: false, error: "Passkey डिव्हाइस पडताळणी फेल." });
      }
      const newCount = authBuf.readUInt32BE(33);
      if (pk.signCount > 0 && newCount <= pk.signCount) {
        logStructured("warn", "security.passkey_cloned_counter", { role, subject, prev: pk.signCount, got: newCount }, req);
        return sendJson(res, 403, { ok: false, code: "CLONED_PASSKEY_COUNTER", error: "Passkey काउंटर विसंगत (संभाव्य क्लोन केलेली की)!" });
      }
      let sigOk = false;
      try { sigOk = verifyWebAuthnAssertionSig(pk.spkiB64, authBuf, cdBuf, sigBuf); } catch { sigOk = false; }
      if (!sigOk) return sendJson(res, 401, { ok: false, code: "INVALID_PASSKEY_SIG", error: "Passkey क्रिप्टोग्राफिक स्वाक्षरी अवैध आहे." });
      pk.signCount = newCount;
      pk.lastUsedAt = Date.now();
      if (role === "admin") {
        const pv = pinDigest(SHOP_SECRET_REF);
        const acc = signAuthAccessToken("admin", "admin", pv);
        const ref = createRefreshSession("admin", "admin", pv);
        await saveDb();
        return sendJson(res, 200, { ok: true, accessToken: acc.token, expiresIn: acc.expiresIn, exp: acc.exp, role: "admin", subject: "admin", via: "passkey" }, { "Set-Cookie": buildRefreshCookie(req, "parth_admin_rt", ref.cookieVal, ref.maxAgeSec) });
      }
      const ag = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === subject);
      if (!ag) return sendJson(res, 401, { ok: false, error: "एजंट खाते सापडले नाही." });
      const pv = pinDigest(getAgentSecret(ag));
      const acc = signAuthAccessToken("agent", ag.code, pv);
      const ref = createRefreshSession("agent", ag.code, pv);
      await saveDb();
      return sendJson(res, 200, { ok: true, accessToken: acc.token, expiresIn: acc.expiresIn, exp: acc.exp, role: "agent", subject: ag.code, via: "passkey", ...buildAgentPortalData(ag) }, { "Set-Cookie": buildRefreshCookie(req, "parth_agent_rt", ref.cookieVal, ref.maxAgeSec) });
    }

    if (req.method === "POST" && u.pathname === "/api/passkeys/recovery-login") {
      const body = await readJsonBody(req, 16 * 1024);
      const role = body.role === "agent" ? "agent" : "admin";
      const subject = role === "admin" ? "admin" : String(body.code || "").trim().toUpperCase();
      const recRlKey = `pkrec:${getClientIp(req)}:${role}:${subject}`;
      const rl = checkAuthRateLimit(recRlKey, 5);
      if (!rl.ok) return sendJson(res, 429, { ok: false, code: "RATE_LIMITED", retryAfterSec: rl.retryAfterSec, error: `⏳ खूप वेळा चुकीचा रिकव्हरी कोड! ${rl.mins} मिनिटांनी प्रयत्न करा.` });
      if (!verifyAndConsumeRecoveryCode(`${role}:${subject}`, body.recoveryCode)) {
        recordAuthFail(recRlKey);
        return sendJson(res, 401, { ok: false, code: "INVALID_RECOVERY_CODE", error: "रिकव्हरी कोड चुकीचा किंवा आधीच वापरलेला आहे." });
      }
      clearAuthFail(recRlKey);
      if (body.revokeLostPasskeys === true && Array.isArray(DB.passkeys)) {
        DB.passkeys = DB.passkeys.filter((p) => !(p && p.role === role && p.subject === subject));
      }
      if (role === "admin") {
        const pv = pinDigest(SHOP_SECRET_REF);
        const acc = signAuthAccessToken("admin", "admin", pv);
        const ref = createRefreshSession("admin", "admin", pv);
        await saveDb();
        return sendJson(res, 200, { ok: true, accessToken: acc.token, expiresIn: acc.expiresIn, exp: acc.exp, role: "admin", subject: "admin", via: "recovery_code" }, { "Set-Cookie": buildRefreshCookie(req, "parth_admin_rt", ref.cookieVal, ref.maxAgeSec) });
      }
      const ag = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === subject);
      if (!ag) return sendJson(res, 401, { ok: false, error: "एजंट खाते सापडले नाही." });
      const pv = pinDigest(getAgentSecret(ag));
      const acc = signAuthAccessToken("agent", ag.code, pv);
      const ref = createRefreshSession("agent", ag.code, pv);
      await saveDb();
      return sendJson(res, 200, { ok: true, accessToken: acc.token, expiresIn: acc.expiresIn, exp: acc.exp, role: "agent", subject: ag.code, via: "recovery_code", ...buildAgentPortalData(ag) }, { "Set-Cookie": buildRefreshCookie(req, "parth_agent_rt", ref.cookieVal, ref.maxAgeSec) });
    }

    if (req.method === "GET" && u.pathname === "/api/passkeys/list") {
      const bearer = extractBearerToken(req);
      const av = bearer ? verifyAuthAccessToken(bearer) : { ok: false };
      if (!av.ok || !["admin", "agent"].includes(av.payload.role)) return sendJson(res, 401, { ok: false, error: "Login required" });
      const role = av.payload.role;
      const subject = role === "admin" ? "admin" : String(av.payload.sub || "");
      const list = (Array.isArray(DB.passkeys) ? DB.passkeys : []).filter((p) => p && p.role === role && p.subject === subject).map((p) => ({ id: p.id, credId: p.credId, label: p.label, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt || 0 }));
      const remRec = (DB.passkeyRecoveryCodes && Array.isArray(DB.passkeyRecoveryCodes[`${role}:${subject}`])) ? DB.passkeyRecoveryCodes[`${role}:${subject}`].filter((x) => !x.used).length : 0;
      return sendJson(res, 200, { ok: true, passkeys: list, unusedRecoveryCodes: remRec });
    }

    if (req.method === "POST" && u.pathname === "/api/passkeys/revoke") {
      const bearer = extractBearerToken(req);
      const av = bearer ? verifyAuthAccessToken(bearer) : { ok: false };
      if (!av.ok || !["admin", "agent"].includes(av.payload.role)) return sendJson(res, 401, { ok: false, error: "Login required" });
      const role = av.payload.role;
      const subject = role === "admin" ? "admin" : String(av.payload.sub || "");
      const body = await readJsonBody(req, 8 * 1024);
      const targetId = String(body.credId || body.id || "").trim();
      DB.passkeys = (Array.isArray(DB.passkeys) ? DB.passkeys : []).filter((p) => !(p && p.role === role && p.subject === subject && (p.id === targetId || p.credId === targetId)));
      await saveDb();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/agents") {
      if (!requireShopPin(req, res)) return;
      const pg = paginateArray((Array.isArray(DB.agents) ? DB.agents : []).map(sanitizeAgentPublic), u, 50, 100);
      return sendJson(res, 200, { ok: true, totalCount: pg.totalCount, offset: pg.offset, limit: pg.limit, hasMore: pg.hasMore, nextOffset: pg.nextOffset, agents: pg.items });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/agents") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 64 * 1024);
      if (body.action === "delete" && body.code) {
        const c = String(body.code).trim().toUpperCase();
        DB.agents = (Array.isArray(DB.agents) ? DB.agents : []).filter((a) => String(a.code || "").toUpperCase() !== c);
      } else {
        const code = String(body.code || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
        const name = String(body.name || "").trim();
        const pin = String(body.pin || "").trim();
        const existing = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === code);
        const pinHash = pin ? hashSecretPin(pin) : getAgentSecret(existing);
        if (!code || !name || !pinHash) return sendJson(res, 400, { ok: false, error: "कोड, नाव व PIN आवश्यक आहे." });
        DB.agents = (Array.isArray(DB.agents) ? DB.agents : []).filter((a) => String(a.code || "").toUpperCase() !== code);
        DB.agents.push({ code, name, mobile: String(body.mobile || "").trim(), pinHash, commissionPct: Math.max(1, Math.min(50, Number(body.commissionPct) || 10)) });
      }
      await saveDb();
      return sendJson(res, 200, { ok: true, agents: DB.agents.map(sanitizeAgentPublic) });
    }

    if (req.method === "GET" && u.pathname === "/api/pending-orders") {
      if (!requireShopPin(req, res)) return;
      const since = Math.max(0, Number(u.searchParams.get("since") || 0) || 0);
      const pendingAll = ORDERS.filter((o) => o.status !== "Done");
      const cursor = pendingAll.reduce((m, o) => Math.max(m, Number(o.statusUpdatedAt || 0), Number(o.resubmittedAt || 0), Number(o.ts || 0)), since);
      const filtered = since > 0
        ? pendingAll.filter((o) => Math.max(Number(o.statusUpdatedAt || 0), Number(o.resubmittedAt || 0), Number(o.ts || 0)) > since)
        : pendingAll;
      const pg = paginateArray(filtered.map((o) => serializeOrderForRole(o, "admin", { compact: true })), u, 60, 100);
      return sendJson(res, 200, { ok: true, cursor, serverTs: Date.now(), incremental: since > 0, totalCount: pg.totalCount, offset: pg.offset, limit: pg.limit, hasMore: pg.hasMore, nextOffset: pg.nextOffset, orders: pg.items });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/orders") {
      if (!requireShopPin(req, res)) return;
      const rzp = getRzpCreds();
      const wa = getWaCreds();
      const safeMeta = {
        ...DB.meta,
        version: getRecordVersion(DB.meta),
        razorpayKeyId: rzp.id,
        razorpayKeySecret: undefined,
        razorpaySecretSet: !!rzp.secret,
        razorpayEnabled: rzp.enabled,
        manualUpiDisabled: !!DB.meta.manualUpiDisabled,
        strictUpiMatch: !!DB.meta.strictUpiMatch,
        upiListenerActive: isUpiListenerActive(),
        upiReceipts: Array.isArray(DB.upiReceipts) ? DB.upiReceipts.slice(0, 20) : [],
        ownerWaPhone: wa.ownerPhone,
        waPhoneId: wa.waPhoneId,
        waToken: undefined,
        waCallMeBotKey: undefined,
        waTokenSet: !!(wa.waToken && wa.waPhoneId),
        waKeySet: !!wa.callMeBotKey,
        textMeBotKey: undefined,
        tmbKeySet: !!wa.textMeBotKey,
        greenApiId: wa.greenApiId,
        greenApiUrl: wa.greenApiUrl,
        greenApiToken: undefined,
        greenTokenSet: !!(wa.greenApiId && wa.greenApiToken),
        ntfyTopic: wa.ntfyTopic,
        tgChatId: wa.tgChatId,
        tgBotToken: undefined,
        tgTokenSet: !!(wa.tgBotToken && wa.tgChatId),
        cloudDb: getCloudDbKind(),
        cloudDiag: lastCloudDiag
      };
      const capNum = Number(DB.meta.dailyOrderCap) || 0;
      const todayCnt = ORDERS.filter((o) => o.ts && new Date(Number(o.ts)).toDateString() === new Date().toDateString()).length;
      const compact = u.searchParams.get("compact") === "1";
      const offset = Math.max(0, Number(u.searchParams.get("offset") || 0) || 0);
      const limit = Math.min(120, Math.max(1, Number(u.searchParams.get("limit") || 120) || 120));
      const pool = u.searchParams.get("includeArchived") === "1" ? [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])] : ORDERS;
      const totalCount = pool.length;
      const pageSlice = pool.slice(offset, offset + limit);
      const out = pageSlice.map((o) => {
        const m10 = String(o.mobile || "").replace(/\D/g, "").slice(-10);
        const linked = m10.length === 10 ? ORDERS.filter((x) => x.id !== o.id && String(x.mobile || "").endsWith(m10)).slice(0, 4).map((x) => ({ token: x.token, cardLabel: x.cardLabel, status: x.status })) : [];
        return serializeOrderForRole(o, "admin", { compact, linkedOrders: linked });
      });
      safeMeta.expressFee = Number(DB.meta.expressFee) || 20;
      safeMeta.dailyOrderCap = capNum;
      safeMeta.todayOrdersCount = todayCnt;
      safeMeta.archivedCount = Array.isArray(DB.archivedOrders) ? DB.archivedOrders.length : 0;
      safeMeta.defaultPinWarning = !SHOP_PIN_HASH && SHOP_PIN === "4321";
      const cursor = out.reduce((m, o) => Math.max(m, Number(o.statusUpdatedAt || 0), Number(o.resubmittedAt || 0), Number(o.ts || 0)), 0);
      const hasMore = offset + out.length < totalCount;
      return sendJson(res, 200, { ok: true, cursor, serverTs: Date.now(), totalCount, offset, limit, hasMore, nextOffset: offset + out.length, compact, meta: safeMeta, orders: out });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/order-media") {
      if (!requireShopPin(req, res)) return;
      const oid = String(u.searchParams.get("id") || "").trim();
      const ord = ORDERS.find((x) => x.id === oid) || (Array.isArray(DB.archivedOrders) ? DB.archivedOrders.find((x) => x.id === oid) : null);
      if (!ord) return sendJson(res, 404, { ok: false, error: "Order not found" });
      const safeAtts = (Array.isArray(ord.attachments) ? ord.attachments : []).map((a) => isFileSafeToServe(a) ? a : { name: a.name, mime: a.mime, scanStatus: a.scanStatus, locked: true, dataUrl: "" });
      const safeDataUrl = ord.dataUrl && ord.uploadScanStatus !== "quarantined" && ord.uploadScanStatus !== "blocked" ? ord.dataUrl : "";
      return sendJson(res, 200, {
        ok: true,
        id: ord.id,
        token: ord.token,
        payProofUrl: ord.payProofUrl || "",
        dataUrl: safeDataUrl,
        uploadScanStatus: ord.uploadScanStatus || "clean",
        fileName: ord.fileName || "",
        mime: ord.mime || "",
        attachments: safeAtts
      });
    }

    if (req.method === "POST" && u.pathname === "/api/sync-config") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 1024 * 1024);
      const cfgCurVer = getRecordVersion(DB.meta);
      const cfgExpVer = extractExpectedVersion(req, body);
      if (cfgExpVer !== null && cfgExpVer !== cfgCurVer) {
        return sendJson(res, 409, buildVersionConflictPayload(
          cfgExpVer,
          cfgCurVer,
          {
            version: cfgCurVer,
            shop: DB.meta.shop || "",
            banner: DB.meta.banner || "",
            holidayNotice: DB.meta.holidayNotice || "",
            shopStatusMode: DB.meta.shopStatusMode || "auto",
            expressFee: Number(DB.meta.expressFee) || 20,
            dailyOrderCap: Number(DB.meta.dailyOrderCap) || 0,
            ratesUpdatedAt: DB.meta.ratesUpdatedAt || 0
          },
          body
        ));
      }
      ["shop", "upi", "phone", "address", "mapUrl", "banner", "holidayNotice", "coupons", "shopStatusMode", "razorpayKeyId", "ownerWaPhone", "waPhoneId", "greenApiId", "greenApiUrl", "ntfyTopic", "tgChatId"].forEach((k) => {
        if (typeof body[k] === "string" && (k !== "shop" || body[k].trim())) DB.meta[k] = body[k].trim();
      });
      if (typeof body.manualUpiDisabled === "boolean") DB.meta.manualUpiDisabled = body.manualUpiDisabled;
      if (typeof body.strictUpiMatch === "boolean") DB.meta.strictUpiMatch = body.strictUpiMatch;
      if (body.expressFee != null && !isNaN(Number(body.expressFee))) DB.meta.expressFee = Math.max(0, Math.round(Number(body.expressFee)));
      ["printBwRate", "printColorRate", "printDuplexRate", "printLegalRate", "printA3Rate", "printBindingRate"].forEach((pk) => {
        if (body[pk] != null && !isNaN(Number(body[pk]))) DB.meta[pk] = Math.max(0, Math.round(Number(body[pk])));
      });
      if (body.dailyOrderCap != null && !isNaN(Number(body.dailyOrderCap))) DB.meta.dailyOrderCap = Math.max(0, Math.round(Number(body.dailyOrderCap)));
      if (typeof body.tgBotToken === "string" && body.tgBotToken.trim()) {
        DB.meta.tgBotToken = body.tgBotToken.trim();
      }
      if (typeof body.razorpayKeySecret === "string" && body.razorpayKeySecret.trim()) {
        DB.meta.razorpayKeySecret = body.razorpayKeySecret.trim();
      }
      if (typeof body.waCallMeBotKey === "string" && body.waCallMeBotKey.trim()) {
        DB.meta.waCallMeBotKey = body.waCallMeBotKey.trim();
      }
      if (typeof body.textMeBotKey === "string" && body.textMeBotKey.trim()) {
        DB.meta.textMeBotKey = body.textMeBotKey.trim();
      }
      if (typeof body.greenApiToken === "string" && body.greenApiToken.trim()) {
        DB.meta.greenApiToken = body.greenApiToken.trim();
      }
      if (typeof body.waToken === "string" && body.waToken.trim()) {
        DB.meta.waToken = body.waToken.trim();
      }
      if (body.clearRazorpaySecret === true) {
        delete DB.meta.razorpayKeySecret;
      }
      let updatedRates = false;
      if (body.rates && typeof body.rates === "object") {
        Object.entries(body.rates).forEach(([k, v]) => {
          const n = Number(v);
          if (!isNaN(n) && n >= 0) { DB.rates[k] = n; updatedRates = true; }
        });
      }
      if (Array.isArray(body.cards)) {
        body.cards.forEach((c) => {
          if (c && c.id && c.rate != null) { DB.rates[c.id] = Number(c.rate) || 0; updatedRates = true; }
          if (Array.isArray(c?.subOpts)) {
            c.subOpts.forEach((s) => {
              if (s && s.sid && s.rate != null) { DB.rates[`${c.id}__${s.sid}`] = Number(s.rate) || 0; updatedRates = true; }
            });
          }
        });
      }
      const sanitizeDocSlots = (arr, maxLen = 12) => (Array.isArray(arr) ? arr : []).slice(0, maxLen).map((d) => ({
        k: String(d?.k || "दस्तऐवज").slice(0, 40),
        l: String(d?.l || "📄 कागदपत्र").slice(0, 120),
        ...(Array.isArray(d?.proofOpts) ? { proofOpts: d.proofOpts.map(String).filter(Boolean).slice(0, 16) } : {}),
        ...(typeof d?.accept === "string" && /^[a-z0-9/*.,_-]+$/i.test(d.accept.trim()) ? { accept: d.accept.trim().slice(0, 80) } : {})
      }));
      if (Array.isArray(body.customCards)) {
        DB.customCards = body.customCards
          .filter((c) => c && typeof c.id === "string" && c.id.trim() && c.lbl)
          .slice(0, 120)
          .map((c) => ({
            id: String(c.id).trim(),
            cat: String(c.cat || "online").trim(),
            ic: String(c.ic || "📄").trim(),
            lbl: String(c.lbl).trim(),
            rate: (c.rate != null && c.rate !== "" && !isNaN(Number(c.rate))) ? Math.max(0, Number(c.rate)) : 0,
            defMode: c.defMode === "pdf" ? "pdf" : "no_pdf",
            feeNote: String(c.feeNote || "").trim(),
            ...(typeof c.eta === "string" && c.eta.trim() ? { eta: c.eta.trim().slice(0, 40) } : {}),
            ...(typeof c.customerBanner === "string" && c.customerBanner.trim() ? { customerBanner: c.customerBanner.trim().slice(0, 240) } : {}),
            ...(typeof c.showDecl === "boolean" ? { showDecl: c.showDecl } : {}),
            docs: Array.isArray(c.docs) ? c.docs.map(String).slice(0, 20) : [],
            docSlots: sanitizeDocSlots(c.docSlots, 12),
            ...(Array.isArray(c.customFields) ? { customFields: c.customFields.map(String).slice(0, 16) } : {}),
            ...(Array.isArray(c.customQuestions) ? { customQuestions: c.customQuestions.map(String).filter(Boolean).slice(0, 15) } : {}),
            ...(typeof c.popular === "boolean" ? { popular: c.popular } : {})
          }));
        updatedRates = true;
      }
      // Also preserve any new non-built-in card sent via body.cards so App catalog additions always sync to web
      if (Array.isArray(body.cards)) {
        const builtInIds = new Set(CARDS.map((x) => x.id));
        const curCust = Array.isArray(DB.customCards) ? [...DB.customCards] : [];
        body.cards.forEach((c) => {
          if (!c || typeof c.id !== "string" || !c.id.trim() || !c.lbl) return;
          const cid = String(c.id).trim();
          if (builtInIds.has(cid) || curCust.some((x) => x.id === cid) || curCust.length >= 120) return;
          curCust.push({
            id: cid,
            cat: String(c.cat || "online").trim(),
            ic: String(c.ic || "📄").trim(),
            lbl: String(c.lbl).trim(),
            rate: (c.rate != null && c.rate !== "" && !isNaN(Number(c.rate))) ? Math.max(0, Number(c.rate)) : 0,
            defMode: c.defMode === "pdf" ? "pdf" : "no_pdf",
            feeNote: String(c.feeNote || "").trim(),
            ...(typeof c.eta === "string" && c.eta.trim() ? { eta: c.eta.trim().slice(0, 40) } : {}),
            ...(typeof c.customerBanner === "string" && c.customerBanner.trim() ? { customerBanner: c.customerBanner.trim().slice(0, 240) } : {}),
            ...(typeof c.showDecl === "boolean" ? { showDecl: c.showDecl } : {}),
            docs: Array.isArray(c.docs) ? c.docs.map(String).slice(0, 20) : [],
            docSlots: sanitizeDocSlots(c.docSlots, 12),
            ...(Array.isArray(c.customFields) ? { customFields: c.customFields.map(String).slice(0, 16) } : {}),
            ...(Array.isArray(c.customQuestions) ? { customQuestions: c.customQuestions.map(String).filter(Boolean).slice(0, 15) } : {}),
            ...(typeof c.popular === "boolean" ? { popular: c.popular } : {})
          });
          updatedRates = true;
        });
        DB.customCards = curCust;
      }
      if (body.customSubOpts && typeof body.customSubOpts === "object") {
        const cleanSubs = {};
        Object.entries(body.customSubOpts).forEach(([cid, list]) => {
          if (!Array.isArray(list)) return;
          const valid = list.filter((s) => s && s.sid && s.lbl).slice(0, 30).map((s) => ({
            sid: String(s.sid).trim(),
            lbl: String(s.lbl).trim(),
            rate: (s.rate != null && s.rate !== "" && !isNaN(Number(s.rate))) ? Math.max(0, Number(s.rate)) : 0,
            mode: s.mode === "pdf" ? "pdf" : "no_pdf",
            feeNote: String(s.feeNote || "").trim(),
            ...(typeof s.eta === "string" && s.eta.trim() ? { eta: s.eta.trim().slice(0, 40) } : {}),
            ...(typeof s.customerBanner === "string" && s.customerBanner.trim() ? { customerBanner: s.customerBanner.trim().slice(0, 240) } : {}),
            ...(typeof s.showDecl === "boolean" ? { showDecl: s.showDecl } : {}),
            ...(Array.isArray(s.docs) ? { docs: s.docs.map(String) } : {}),
            ...(Array.isArray(s.docSlots) ? { docSlots: sanitizeDocSlots(s.docSlots, 12) } : {}),
            ...(Array.isArray(s.customFields) ? { customFields: s.customFields.map(String).slice(0, 16) } : {}),
            ...(Array.isArray(s.customQuestions) ? { customQuestions: s.customQuestions.map(String).filter(Boolean).slice(0, 15) } : {})
          }));
          if (valid.length) cleanSubs[cid] = valid;
        });
        DB.customSubOpts = cleanSubs;
        updatedRates = true;
      }
      if (Array.isArray(body.hiddenIds)) {
        DB.hiddenIds = body.hiddenIds.map(String).filter(Boolean).slice(0, 120);
        updatedRates = true;
      }
      if (body.serviceOverrides && typeof body.serviceOverrides === "object") {
        const cleanOv = {};
        Object.entries(body.serviceOverrides).forEach(([k, v]) => {
          if (!k || !v || typeof v !== "object") return;
          const row = {};
          if (typeof v.lbl === "string" && v.lbl.trim()) row.lbl = v.lbl.trim().slice(0, 80);
          if (typeof v.ic === "string" && v.ic.trim()) row.ic = v.ic.trim().slice(0, 12);
          if (typeof v.cat === "string" && v.cat.trim()) row.cat = v.cat.trim().slice(0, 20);
          if (typeof v.feeNote === "string") row.feeNote = v.feeNote.trim().slice(0, 200);
          if (typeof v.eta === "string" && v.eta.trim()) row.eta = v.eta.trim().slice(0, 40);
          if (typeof v.customerBanner === "string") row.customerBanner = v.customerBanner.trim().slice(0, 240);
          if (typeof v.showDecl === "boolean") row.showDecl = v.showDecl;
          if (v.mode === "pdf" || v.mode === "no_pdf") row.mode = v.mode;
          if (Array.isArray(v.docs)) row.docs = v.docs.map(String).filter(Boolean).slice(0, 20);
          if (Array.isArray(v.docSlots)) row.docSlots = sanitizeDocSlots(v.docSlots, 12);
          if (Array.isArray(v.customFields)) row.customFields = v.customFields.map(String).filter(Boolean).slice(0, 16);
          if (Array.isArray(v.customQuestions)) row.customQuestions = v.customQuestions.map(String).filter(Boolean).slice(0, 15);
          if (typeof v.popular === "boolean") row.popular = v.popular;
          if (Object.keys(row).length) cleanOv[String(k)] = row;
        });
        DB.serviceOverrides = cleanOv;
        stripStaleLegacyOverrides(DB.serviceOverrides);
        updatedRates = true;
      }
      if (updatedRates) DB.meta.ratesUpdatedAt = Date.now();
      DB.meta.version = getRecordVersion(DB.meta) + 1;
      await saveDb({ forceMeta: true, forceRates: updatedRates });
      return sendJson(res, 200, { ok: true, version: DB.meta.version, cardsCount: getEffectiveCards().length, ratesCount: Object.keys(DB.rates).length, ratesUpdatedAt: DB.meta.ratesUpdatedAt || 0 });
    }

    if (req.method === "POST" && u.pathname === "/api/sync-upi-receipts") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 256 * 1024);
      if (body.listenerActive !== false) DB.meta.upiListenerActiveAt = Date.now();
      const incoming = Array.isArray(body.receipts) ? body.receipts : [];
      if (!Array.isArray(DB.upiReceipts)) DB.upiReceipts = [];
      let added = 0;
      let autoMatched = 0;
      incoming.forEach((r) => {
        if (!r || !(Number(r.amount) > 0)) return;
        const rid = String(r.id || `${r.amount}_${r.ts || Date.now()}`);
        if (DB.upiReceipts.some((x) => x.id === rid)) return;
        const cleanUtr = String(r.utr || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
        const item = {
          id: rid,
          amount: Number(r.amount),
          utr: cleanUtr,
          sender: String(r.sender || "").slice(0, 60),
          pkg: String(r.pkg || "").slice(0, 60),
          ts: Number(r.ts) || Date.now(),
          usedByOrder: ""
        };
        DB.upiReceipts.unshift(item);
        added++;
        const match = ORDERS.find((o) => o && !o.razorpayVerified && !o.upiAutoVerified && o.status !== "Rejected"
          && (Date.now() - Number(o.ts || 0)) < 35 * 60 * 1000
          && ((item.utr && String(o.utr || "").toUpperCase() === item.utr) || Math.abs(Number(o.rate || 0) - item.amount) < 0.01));
        if (match) {
          match.upiAutoVerified = true;
          match.upiMismatchWarning = false;
          match.payMethod = "UPI_SMS_Verified";
          match.upiMatchedBank = item.sender || item.pkg || "Bank UPI";
          item.usedByOrder = match.token || match.id;
          autoMatched++;
        }
      });
      if (DB.upiReceipts.length > 80) DB.upiReceipts.length = 80;
      await saveDb();
      return sendJson(res, 200, { ok: true, added, autoMatched, total: DB.upiReceipts.length });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/upi-receipts") {
      if (!requireShopPin(req, res)) return;
      const pg = paginateArray(DB.upiReceipts, u, 50, 100);
      return sendJson(res, 200, { ok: true, listenerActive: isUpiListenerActive(), totalCount: pg.totalCount, offset: pg.offset, limit: pg.limit, hasMore: pg.hasMore, nextOffset: pg.nextOffset, receipts: pg.items });
    }

    if (req.method === "POST" && u.pathname === "/api/razorpay-webhook") {
      const rzp = getRzpCreds();
      let tooLarge = false;
      const rawBuf = await new Promise((resolve) => {
        const c = [];
        let total = 0;
        req.on("data", (x) => {
          total += x.length;
          if (total > 512 * 1024) { tooLarge = true; try { req.destroy(); } catch {} return; }
          c.push(x);
        });
        req.on("end", () => resolve(Buffer.concat(c)));
        req.on("error", () => resolve(Buffer.alloc(0)));
      });
      if (tooLarge) return sendJson(res, 413, { ok: false, error: "Webhook payload too large" });
      const sig = String(req.headers["x-razorpay-signature"] || "");
      const dedicatedWebhookSec = String(process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
      const allowFallback = !IS_PRODUCTION && process.env.STRICT_SEPARATE_WEBHOOK_SECRET !== "1";
      const sec = dedicatedWebhookSec || (allowFallback ? String(rzp.secret || "") : "");
      if (!sec) return sendJson(res, 503, { ok: false, error: dedicatedWebhookSec ? "Webhook secret not configured" : "RAZORPAY_WEBHOOK_SECRET must be set separately from API key secret in production" });
      if (!sig) return sendJson(res, 403, { ok: false, error: "Missing webhook signature" });
      const exp = crypto.createHmac("sha256", sec).update(rawBuf).digest("hex");
      if (!safeEqualStr(exp, sig)) return sendJson(res, 403, { ok: false, error: "Invalid webhook signature" });
      let ev = null;
      try {
        ev = JSON.parse(rawBuf.toString("utf8") || "{}");
      } catch {
        return sendJson(res, 400, { ok: false, error: "Malformed webhook JSON" });
      }
      if (!DB.webhookEvents || typeof DB.webhookEvents !== "object") DB.webhookEvents = {};
      const evId = String(req.headers["x-razorpay-event-id"] || "").trim()
        || ("sha256:" + crypto.createHash("sha256").update(rawBuf).digest("hex").slice(0, 32));
      if (DB.webhookEvents[evId]) {
        return sendJson(res, 200, { ok: true, duplicateEvent: true });
      }
      const evKeys = Object.keys(DB.webhookEvents);
      if (evKeys.length > 500) {
        const cut = Date.now() - 48 * 60 * 60 * 1000;
        for (const k of evKeys) {
          if (Number(DB.webhookEvents[k]?.ts || 0) < cut) delete DB.webhookEvents[k];
        }
      }
      const evName = String(ev?.event || "").toLowerCase();
      const p = ev?.payload?.payment?.entity || {};
      const payId = String(p.id || "").trim();
      const rzpOrderId = String(p.order_id || "").trim();
      let authStatus = "";
      let authAmountPaise = Number(p.amount || 0);
      let authCurrency = String(p.currency || "INR").toUpperCase();
      if (payId && rzp.enabled) {
        try {
          const authPay = await rzpRequest("GET", `/v1/payments/${encodeURIComponent(payId)}`);
          if (authPay && authPay.id) {
            authStatus = String(authPay.status || "").toLowerCase();
            if (authPay.amount != null) authAmountPaise = Number(authPay.amount);
            if (authPay.currency) authCurrency = String(authPay.currency).toUpperCase();
          }
        } catch {}
      }
      if (!authStatus) {
        if (evName === "payment.captured" || evName === "order.paid") authStatus = "captured";
        else if (evName === "payment.authorized") authStatus = "authorized";
        else if (evName === "payment.failed") authStatus = "failed";
        else if (evName.startsWith("refund.")) authStatus = "refunded";
        else authStatus = String(p.status || "").toLowerCase();
      }
      if (evName.startsWith("refund.")) authStatus = "refunded";
      let reconciled = 0;
      if (authStatus && authCurrency === "INR") {
        for (const ord of ORDERS) {
          if (!ord) continue;
          const matched = (payId && ord.razorpayPaymentId === payId) || (rzpOrderId && ord.razorpayOrderId === rzpOrderId);
          if (!matched) continue;
          const expectedPaise = Math.round((Number(ord.rate) || 0) * 100);
          if (authStatus === "captured" && authAmountPaise < expectedPaise) continue;
          if (payId && !ord.razorpayPaymentId) ord.razorpayPaymentId = payId;
          if (applyMonotonicPayState(ord, authStatus)) {
            appendAudit(ord, "Webhook", `पेमेंट स्टेटस अपडेट: ${authStatus}${payId ? " (" + payId + ")" : ""}`);
            reconciled++;
          }
        }
        if (rzpOrderId && DB.rzpCheckouts && typeof DB.rzpCheckouts === "object") {
          for (const rec of Object.values(DB.rzpCheckouts)) {
            if (rec && rec.rzpOrderId === rzpOrderId) {
              applyMonotonicPayState(rec, authStatus);
              if (payId) rec.paymentId = payId;
            }
          }
        }
      }
      DB.webhookEvents[evId] = { event: evName, ts: Date.now(), payId, rzpOrderId, authStatus };
      await saveDb();
      if (authStatus === "captured") {
        const rs = Math.round(authAmountPaise / 100);
        notifyOwnerText(`Razorpay Rs.${rs}`, `💰 Razorpay पेमेंट जमा!\nरक्कम: ₹${rs}\nपद्धत: ${p.method || "UPI"}\nID: ${payId}\nमोबाईल: ${p.contact || ""}`).catch(() => {});
      }
      return sendJson(res, 200, { ok: true, event: evName, paymentStatus: authStatus, reconciled });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/test-whatsapp") {
      if (!requireShopPin(req, res)) return;
      const wa = getWaCreds();
      const hasAny = !!wa.ntfyTopic || !!(wa.tgBotToken && wa.tgChatId) || (wa.ownerPhone.length === 10 && (wa.callMeBotKey || wa.textMeBotKey || (wa.greenApiId && wa.greenApiToken) || (wa.waToken && wa.waPhoneId)));
      if (!hasAny) {
        return sendJson(res, 400, { ok: false, error: "प्रथम ntfy Topic नाव (सर्वात जलद) किंवा Telegram / WhatsApp Key सेव्ह करा." });
      }
      const r = await notifyOwnerWhatsApp({ token: "WEB-TEST", cardLabel: "टेस्ट सेवा अलर्ट", rate: 50, customerName: "Test Customer", mobile: wa.ownerPhone || "9503974005", razorpayVerified: false, utr: "TEST1234" });
      const errDetail = (r.errors && r.errors.length) ? r.errors.join(" | ") : "अलर्ट पाठवताना सर्व्हर त्रुटी — सेटिंग्ज तपासा.";
      return sendJson(res, r.ok ? 200 : 502, { ok: r.ok, sentVia: r.sentVia, error: r.ok ? "" : errDetail });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/send-report") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 64 * 1024);
      const tdy = new Date().toDateString();
      const tOrds = ORDERS.filter((o) => o.ts && new Date(Number(o.ts)).toDateString() === tdy);
      const tRev = tOrds.filter((o) => o.status === "Done").reduce((s, o) => s + (Number(o.rate) || 0), 0);
      const defTxt = `📊 *${DB.meta.shop || SHOP_NAME}* — आजचा सारांश\nआजचे वेब अर्ज: ${tOrds.length}\nपूर्ण कमाई: ₹${tRev}\nएकूण प्रलंबित: ${ORDERS.filter((o) => o.status !== "Done").length}`;
      const txt = String(body.text || "").trim() || defTxt;
      const r = await notifyOwnerText("Daily Business Report", txt);
      const errDetail = (r.errors && r.errors.length) ? r.errors.join(" | ") : "रिपोर्ट पाठवताना त्रुटी — अलर्ट सेटिंग्ज तपासा.";
      return sendJson(res, r.ok ? 200 : 502, { ok: r.ok, sentVia: r.sentVia, error: r.ok ? "" : errDetail });
    }

    if (req.method === "POST" && u.pathname === "/api/backup/push") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 4 * 1024 * 1024);
      const snap = { ts: Date.now(), source: String(body.source || "app"), data: body.data || body };
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(path.join(DATA_DIR, "app_backup.json"), JSON.stringify(snap), "utf8");
      } catch {}
      if (getCloudDbKind() !== "local") await cloudDbSet("parth_app_backup_v1", snap);
      return sendJson(res, 200, { ok: true, ts: snap.ts, cloudDb: getCloudDbKind() });
    }

    if (req.method === "GET" && u.pathname === "/api/backup/pull") {
      if (!requireShopPin(req, res)) return;
      let snap = null;
      if (getCloudDbKind() !== "local") snap = await cloudDbGet("parth_app_backup_v1");
      if (!snap) {
        try { snap = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "app_backup.json"), "utf8")); } catch {}
      }
      if (!snap) return sendJson(res, 404, { ok: false, error: "क्लाउडवर कोणताही बॅकअप सापडला नाही." });
      return sendJson(res, 200, { ok: true, backup: snap });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/update-status") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 64 * 1024);
      let ord = ORDERS.find((o) => o.id === body.id || (body.token && String(o.token || "").toUpperCase() === String(body.token).toUpperCase().replace(/^#/, "")));
      if (!ord) {
        if (!body.token && !body.mobile && !body.customerName) return sendJson(res, 404, { ok: false, error: "Order not found" });
        if (body.status === "Done" && body.cardType !== "scan_print" && body.allowNoPdf !== true) {
          return sendJson(res, 400, { ok: false, error: "⚠️ या ऑर्डरची फायनल PDF अद्याप अपलोड नाही — PDF येईपर्यंत पूर्ण करता येणार नाही." });
        }
        ord = {
          id: String(body.id || ("web_" + Date.now())),
          token: String(body.token || "WEB").replace(/^#/, ""),
          requestMode: body.requestMode === "pdf" ? "pdf" : "no_pdf",
          cardType: String(body.cardType || ""),
          subOptId: String(body.subOptId || ""),
          cardLabel: String(body.cardLabel || "ऑनलाईन सेवा"),
          rate: Number(body.rate) || 50,
          customerName: String(body.customerName || "ग्राहक").trim(),
          mobile: String(body.mobile || "").replace(/\D/g, "").slice(-10),
          payMethod: String(body.payMethod || (body.razorpayVerified ? "Razorpay" : "UPI_QR")),
          utr: String(body.utr || ""),
          razorpayVerified: !!body.razorpayVerified,
          details: (body.details && typeof body.details === "object") ? body.details : {},
          status: String(body.status || "Pending"),
          statusNote: String(body.statusNote || "").trim(),
          ts: Number(body.ts) || Date.now(),
          version: 1
        };
        ORDERS.unshift(ord);
      } else {
        const ordCurVer = getRecordVersion(ord);
        const ordExpVer = extractExpectedVersion(req, body);
        if (ordExpVer !== null && ordExpVer !== ordCurVer) {
          return sendJson(res, 409, buildVersionConflictPayload(
            ordExpVer,
            ordCurVer,
            serializeOrderForRole(ord, "admin", { compact: true }),
            { id: ord.id, token: ord.token, status: body.status || "", statusNote: body.statusNote ?? "" }
          ));
        }
        if (body.status === "Done" && !ord.readyFile && ord.cardType !== "scan_print" && body.allowNoPdf !== true) {
          return sendJson(res, 400, { ok: false, error: "⚠️ या ऑर्डरची फायनल PDF अद्याप अपलोड नाही — PDF येईपर्यंत पूर्ण करता येणार नाही." });
        }
        if (body.status) ord.status = String(body.status);
        if (body.statusNote != null) ord.statusNote = String(body.statusNote).trim();
        ord.statusUpdatedAt = Number(body.statusUpdatedAt) || Date.now();
        ord.version = ordCurVer + 1;
      }
      if (ord.status === "Done") {
        creditOrderLoyalty(ord);
      }
      appendAudit(ord, body.by || "Admin", `स्टेटस बदल: ${ord.status}${ord.statusNote ? " (" + ord.statusNote + ")" : ""}`);
      await saveDb();
      const base = getPortalBaseUrl(req);
      const trackUrl = base ? `${base}/track?q=${encodeURIComponent(ord.token || "")}` : `/track?q=${encodeURIComponent(ord.token || "")}`;
      if (ord.mobile && ord.status && ord.status !== "Pending") {
        let waTxt = `नमस्कार ${ord.customerName}, तुमच्या *${ord.cardLabel}* (#${ord.token}) अर्जाची स्थिती: *${ord.status}*${ord.statusNote ? `\n💬 टीप: ${ord.statusNote}` : ""}\n🔍 पोर्टलवर पहा:\n${trackUrl}`;
        if (ord.status === "Rejected") {
          waTxt = `❌ नमस्कार ${ord.customerName}, तुमचा *${ord.cardLabel}* (#${ord.token}) अर्ज *नाकारला (Rejected)* गेला आहे.\n💬 कारण: ${ord.statusNote || "पेमेंट पडताळणी अपूर्ण / कागदपत्र त्रुटी"}\n🔍 तपशील पाहण्यासाठी / पुन्हा अर्ज करण्यासाठी:\n${trackUrl}`;
        } else if (ord.status === "Reverted") {
          waTxt = `🔁 नमस्कार ${ord.customerName}, तुमच्या *${ord.cardLabel}* (#${ord.token}) अर्जासाठी दुरुस्ती / नवीन कागदपत्र हवे आहे.\n💬 सूचना: ${ord.statusNote || "कृपया स्पष्ट कागदपत्र पुन्हा अपलोड करा"}\n📤 येथे अपलोड करा:\n${trackUrl}`;
        }
        sendCustomerWa(ord.mobile, waTxt).catch(() => {});
      }
      return sendJson(res, 200, { ok: true, version: getRecordVersion(ord) });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/sync-orders") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 512 * 1024);
      const list = Array.isArray(body.orders) ? body.orders.slice(0, 40) : [];
      let changed = 0;
      list.forEach((it) => {
        if (!it || (!it.id && !it.token)) return;
        const tok = String(it.token || "").replace(/^#/, "").toUpperCase();
        const mob = String(it.mobile || "").replace(/\D/g, "").slice(-10);
        let ord = ORDERS.find((o) => o.id === it.id || (tok && mob && String(o.token || "").toUpperCase() === tok && String(o.mobile || "").endsWith(mob)));
        if (!ord) {
          ORDERS.unshift({
            id: String(it.id || ("web_" + Date.now())),
            token: tok || "WEB",
            requestMode: it.requestMode === "pdf" ? "pdf" : "no_pdf",
            cardType: String(it.cardType || ""),
            subOptId: String(it.subOptId || ""),
            cardLabel: String(it.cardLabel || "ऑनलाईन सेवा"),
            rate: Number(it.rate) || 50,
            customerName: String(it.customerName || "ग्राहक").trim(),
            mobile: mob,
            payMethod: String(it.payMethod || (it.razorpayVerified ? "Razorpay" : "UPI_QR")),
            utr: String(it.utr || ""),
            razorpayVerified: !!it.razorpayVerified,
            details: (it.details && typeof it.details === "object") ? it.details : {},
            status: String(it.status || "Pending"),
            statusNote: String(it.statusNote || "").trim(),
            ts: Number(it.ts) || Date.now()
          });
          changed++;
        } else if (it.status && it.status !== "Pending" && Number(it.statusUpdatedAt || it.ts || 0) >= Number(ord.resubmittedAt || 0) && (ord.status === "Pending" || ord.status !== it.status)) {
          if (it.status === "Done" && !ord.readyFile && ord.cardType !== "scan_print" && !it.allowNoPdf) {
            if (it.details && typeof it.details === "object" && Object.keys(it.details).length && !Object.keys(ord.details || {}).length) {
              ord.details = it.details;
              changed++;
            }
          } else {
            ord.status = String(it.status);
            if (it.statusNote != null) ord.statusNote = String(it.statusNote).trim();
            ord.statusUpdatedAt = Number(it.statusUpdatedAt) || Date.now();
            if (it.details && typeof it.details === "object" && Object.keys(it.details).length && !Object.keys(ord.details || {}).length) {
              ord.details = it.details;
            }
            changed++;
          }
        } else if (it.details && typeof it.details === "object" && Object.keys(it.details).length && !Object.keys(ord.details || {}).length) {
          ord.details = it.details;
          changed++;
        }
        if (ord && ord.status === "Done") creditOrderLoyalty(ord);
      });
      if (changed > 0) await saveDb();
      return sendJson(res, 200, { ok: true, changed, total: ORDERS.length });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/fulfill") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 20 * 1024 * 1024);
      let ord = ORDERS.find((o) => o.id === body.id || (body.token && String(o.token || "").toUpperCase() === String(body.token).toUpperCase().replace(/^#/, "")));
      if (!ord) {
        if (!body.token && !body.mobile && !body.customerName) return sendJson(res, 404, { ok: false, error: "Order not found" });
        ord = {
          id: String(body.id || ("web_" + Date.now())),
          token: String(body.token || "WEB").replace(/^#/, ""),
          requestMode: body.requestMode === "pdf" ? "pdf" : "no_pdf",
          cardType: String(body.cardType || ""),
          subOptId: String(body.subOptId || ""),
          cardLabel: String(body.cardLabel || "ऑनलाईन सेवा"),
          rate: Number(body.rate) || 50,
          customerName: String(body.customerName || "ग्राहक").trim(),
          mobile: String(body.mobile || "").replace(/\D/g, "").slice(-10),
          payMethod: String(body.payMethod || "UPI_QR"),
          utr: String(body.utr || ""),
          razorpayVerified: !!body.razorpayVerified,
          details: (body.details && typeof body.details === "object") ? body.details : {},
          status: "Done",
          statusNote: "",
          ts: Number(body.ts) || Date.now()
        };
        ORDERS.unshift(ord);
      }
      if (body.dataUrl) {
        if (body.quarantineFirst === true) {
          const pre = validateUploadDataUrl(body.dataUrl, body.mime || "", 12 * 1024 * 1024, { skipMalwareScan: true });
          if (!pre.ok) return sendJson(res, 400, { ok: false, error: pre.error });
          const qRec = quarantineUploadFile({ name: String(body.fileName || `${ord.token}.pdf`).slice(0, 80), mime: pre.mime, dataUrl: String(body.dataUrl) }, { id: ord.id, kind: "ready" });
          ord.readyFile = {
            name: qRec.name,
            mime: qRec.mime,
            quarantineId: qRec.id,
            scanStatus: "quarantined",
            dataUrl: "" // locked away in quarantine until scanQuarantinedUpload passes!
          };
          await saveDb();
          return sendJson(res, 202, { ok: true, id: ord.id, token: ord.token, scanStatus: "quarantined", quarantineId: qRec.id });
        }
        const fv = validateUploadDataUrl(body.dataUrl, body.mime || "", 12 * 1024 * 1024, { fileName: body.fileName || "" });
        if (!fv.ok) return sendJson(res, fv.malwareBlocked ? 422 : 400, { ok: false, code: fv.malwareBlocked ? "MALWARE_BLOCKED" : "INVALID_UPLOAD", error: fv.error });
        ord.readyFile = {
          name: String(body.fileName || `${ord.token}.pdf`).slice(0, 80),
          mime: fv.mime,
          scanStatus: "clean",
          dataUrl: String(body.dataUrl)
        };
      }
      if (body.details && typeof body.details === "object" && Object.keys(body.details).length && !Object.keys(ord.details || {}).length) {
        ord.details = sanitizeOrderDetails(body.details);
      }
      ord.status = "Done";
      ord.statusUpdatedAt = Date.now();
      creditOrderLoyalty(ord);
      appendAudit(ord, body.by || "Admin", "तयार PDF अपलोड करून ऑर्डर पूर्ण केली");
      if (body.statusNote != null) ord.statusNote = String(body.statusNote).trim();
      delete ord.dataUrl;
      delete ord.payProofUrl;
      delete ord.attachments;
      await saveDb();
      const base = getPortalBaseUrl(req);
      const trackUrl = base ? `${base}/track?q=${encodeURIComponent(ord.token || "")}` : `/track?q=${encodeURIComponent(ord.token || "")}`;
      const cap = `नमस्कार ${ord.customerName}, तुमचे *${ord.cardLabel}* (#${ord.token}) तयार झाले आहे ✅!\n📥 PDF डाउनलोड लिंक:\n${trackUrl}\n⭐ सेवा आवडली असल्यास ५-स्टार रिव्ह्यू नक्की द्या: ${trackUrl}${DB.meta.mapUrl ? `\n🗺️ Google Map Review:\n${DB.meta.mapUrl}` : ""}`;
      sendCustomerWa(ord.mobile, cap).catch(() => {});
      if (base && ord.readyFile && ord.readyFile.dataUrl) {
        const directFileUrl = `${base}/api/order-result?id=${encodeURIComponent(ord.id)}&q=${encodeURIComponent(ord.token || "")}`;
        sendCustomerWaFile(ord.mobile, directFileUrl, ord.readyFile.name || `${ord.token}.pdf`, `📄 *${ord.cardLabel}* (#${ord.token}) — ${DB.meta.shop || SHOP_NAME}`).catch(() => {});
      }
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && u.pathname === "/api/mark-done") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 32 * 1024);
      const ord = ORDERS.find((o) => o.id === body.id);
      if (ord) {
        if (!ord.readyFile && ord.cardType !== "scan_print" && body.allowNoPdf !== true) {
          return sendJson(res, 400, { ok: false, error: "⚠️ या ऑर्डरची फायनल PDF अद्याप अपलोड नाही — फायनल PDF येईपर्यंत काम पूर्ण करता येणार नाही." });
        }
        ord.status = "Done";
        creditOrderLoyalty(ord);
        delete ord.dataUrl;
        delete ord.payProofUrl;
        delete ord.attachments;
        await saveDb();
        const base = getPortalBaseUrl(req);
        const trackUrl = base ? `${base}/track?q=${encodeURIComponent(ord.token || "")}` : `/track?q=${encodeURIComponent(ord.token || "")}`;
        sendCustomerWa(ord.mobile, `नमस्कार ${ord.customerName}, तुमचे *${ord.cardLabel}* (#${ord.token}) काम पूर्ण झाले आहे ✅!\n🔍 स्टेटस व पावती पहा:\n${trackUrl}`).catch(() => {});
      }
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/request-extra") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 32 * 1024);
      const amt = Math.max(0, Math.round(Number(body.amount) || 0));
      const ord = ORDERS.find((o) => o.id === body.id || (body.token && String(o.token || "").toUpperCase() === String(body.token).toUpperCase().replace(/^#/, "")));
      if (!ord) return sendJson(res, 404, { ok: false, error: "ऑर्डर सापडली नाही" });
      if (amt <= 0) return sendJson(res, 400, { ok: false, error: "अतिरिक्त रक्कम ₹1 किंवा जास्त टाका" });
      ord.extraFeeReq = amt;
      ord.extraFeeNote = String(body.note || "अतिरिक्त शासकीय / प्रिंट फी").trim().slice(0, 120);
      await saveDb();
      const base = getPortalBaseUrl(req);
      const trackUrl = base ? `${base}/track?q=${encodeURIComponent(ord.token || "")}` : `/track?q=${encodeURIComponent(ord.token || "")}`;
      if (ord.mobile) {
        sendCustomerWa(ord.mobile, `💳 नमस्कार ${ord.customerName}, तुमच्या *${ord.cardLabel}* (#${ord.token}) साठी अतिरिक्त शुल्क ₹${amt} (${ord.extraFeeNote}) आवश्यक आहे.\n👇 खालील लिंकवर ऑनलाइन भरा:\n${trackUrl}`).catch(() => {});
      }
      return sendJson(res, 200, { ok: true, trackUrl, amount: amt });
    }

    if (req.method === "POST" && u.pathname === "/api/pay-extra-fee") {
      const body = await readJsonBody(req);
      const ord = ORDERS.find((o) => o.id === body.id);
      if (!ord || !(Number(ord.extraFeeReq) > 0)) return sendJson(res, 404, { ok: false, error: "अतिरिक्त फी रिक्वेस्ट उपलब्ध नाही" });
      const amt = Number(ord.extraFeeReq);
      const extraIdemKey = String(body.clientOrderId || req.headers["x-idempotency-key"] || "").trim();
      const idem = claimIdempotencyKey(extraIdemKey, { kind: "extra", customer: ord.mobile || "", orderRef: ord.id, amount: amt, currency: "INR" });
      if (!idem.ok) {
        if (idem.conflict) return sendJson(res, 422, { ok: false, conflict: true, error: "अतिरिक्त फी तपशील जुळत नाही." });
        return sendJson(res, 409, { ok: false, duplicate: true, idempotentReplay: idem.existing?.state === "done", token: ord.token, paid: amt, totalRate: ord.rate, error: "अतिरिक्त शुल्क आधीच जमा झाले आहे." });
      }
      try {
        const payCheck = await verifyIncomingOrderPayment(body, amt, getRzpCreds());
        if (!payCheck.ok) { finishIdempotencyKey(idem.key, false); return sendJson(res, payCheck.status || 400, { ok: false, error: payCheck.error }); }
        if (payCheck.matchedRx) payCheck.matchedRx.usedByOrder = `${ord.token}_EXTRA`;
        ord.extraFeePaid = (Number(ord.extraFeePaid) || 0) + amt;
        ord.rate = (Number(ord.rate) || 0) + amt;
        ord.extraFeeReq = 0;
        if (payCheck.utrClean) ord.extraUtr = payCheck.utrClean;
        applyMonotonicPayState(ord, payCheck.paymentStatus || (payCheck.razorpayVerified ? "captured" : "pending_verification"));
        ord.statusNote = `✅ अतिरिक्त शुल्क ₹${amt} जमा (${payCheck.payMethod})`;
        finishIdempotencyKey(idem.key, true, ord.token, { bindingHash: idem.bindingHash, orderId: ord.id, paymentStatus: ord.paymentStatus || "" });
        await saveDb();
        notifyOwnerText(`Extra Paid #${ord.token}`, `💰 अतिरिक्त फी जमा! #${ord.token}\nनाव: ${ord.customerName}\nरक्कम: +₹${amt}`).catch(() => {});
        return sendJson(res, 200, { ok: true, paid: amt, totalRate: ord.rate, paymentStatus: ord.paymentStatus || "captured" });
      } catch (e) {
        finishIdempotencyKey(idem.key, false);
        throw e;
      }
    }

    if (req.method === "POST" && u.pathname === "/api/admin/create-order") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 1024 * 1024);
      const cardsNow = getEffectiveCards();
      const card = cardsNow.find((c) => c.id === body.cardType) || cardsNow[0];
      const mob = String(body.mobile || "").replace(/\D/g, "").slice(-10);
      const name = String(body.customerName || "").trim();
      if (!name) return sendJson(res, 400, { ok: false, error: "ग्राहकाचे नाव आवश्यक आहे" });
      const rawRate = body.rate != null && body.rate !== "" ? Number(body.rate) : Number(card?.rate ?? 50);
      if (!Number.isFinite(rawRate) || rawRate < 0) return sendJson(res, 400, { ok: false, error: "दर शून्य किंवा धन संख्या असणे आवश्यक आहे." });
      const token = genWebToken();
      const order = {
        id: "web_" + Date.now(),
        token,
        requestMode: "no_pdf",
        cardType: card?.id || body.cardType || "income",
        subOptId: String(body.subOptId || ""),
        cardLabel: String(body.cardLabel || card?.lbl || "ऑनलाईन सेवा"),
        rate: rawRate,
        customerName: name,
        mobile: mob,
        payMethod: "COUNTER",
        utr: "COUNTER",
        razorpayVerified: true,
        fileName: "Counter / WhatsApp Order",
        details: sanitizeOrderDetails(body.details),
        assignedStaff: String(body.assignedStaff || ""),
        agentCode: String(body.agentCode || "").trim().toUpperCase(),
        internalNote: String(body.internalNote || ""),
        isUrgent: !!body.isUrgent,
        status: "Pending",
        statusNote: "काउंटरवरून ऑर्डर नोंदवली आहे",
        ts: Date.now()
      };
      ORDERS.unshift(order);
      await saveDb();
      const base = getPortalBaseUrl(req);
      const trackUrl = base ? `${base}/track?q=${encodeURIComponent(token)}` : `/track?q=${encodeURIComponent(token)}`;
      if (mob.length === 10) {
        sendCustomerWa(mob, `नमस्कार ${name}, *${DB.meta.shop || SHOP_NAME}* कडे तुमची *${order.cardLabel}* ऑर्डर (#${token}, ₹${order.rate}) नोंदवली आहे ✅.\n🔍 स्टेटस व तयार PDF लिंक:\n${trackUrl}`).catch(() => {});
      }
      return sendJson(res, 200, { ok: true, id: order.id, token, trackUrl });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/update-order") {
      if (!requireShopPin(req, res)) return;
      const body = pickAllowedFields(await readJsonBody(req, 512 * 1024), ROLE_FIELD_PERMISSIONS.admin.writableOrderUpdate);
      const ord = ORDERS.find((o) => o.id === body.id || (body.token && String(o.token || "").toUpperCase() === String(body.token).toUpperCase().replace(/^#/, "")));
      if (!ord) return sendJson(res, 404, { ok: false, error: "ऑर्डर सापडली नाही" });
      const ordCurVer = getRecordVersion(ord);
      const ordExpVer = extractExpectedVersion(req, body);
      if (ordExpVer !== null && ordExpVer !== ordCurVer) {
        return sendJson(res, 409, buildVersionConflictPayload(
          ordExpVer,
          ordCurVer,
          serializeOrderForRole(ord, "admin", { compact: true }),
          body
        ));
      }
      if (typeof body.customerName === "string" && body.customerName.trim()) ord.customerName = body.customerName.trim();
      if (typeof body.mobile === "string") ord.mobile = body.mobile.replace(/\D/g, "").slice(-10) || ord.mobile;
      if (body.rate != null && body.rate !== "") {
        const nr = Number(body.rate);
        if (!Number.isFinite(nr) || nr < 0) return sendJson(res, 400, { ok: false, error: "दर शून्य किंवा धन संख्या असणे आवश्यक आहे." });
        ord.rate = nr;
      }
      if (typeof body.internalNote === "string") ord.internalNote = body.internalNote.trim();
      if (typeof body.isUrgent === "boolean") ord.isUrgent = body.isUrgent;
      if (body.details && typeof body.details === "object") {
        ord.details = Object.assign({}, ord.details || {}, sanitizeOrderDetails(body.details));
      }
      ord.version = ordCurVer + 1;
      await saveDb();
      return sendJson(res, 200, { ok: true, id: ord.id, token: ord.token, version: ord.version });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/order-extra-meta") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 6 * 1024 * 1024);
      const ord = ORDERS.find((o) => o.id === body.id || (body.token && String(o.token || "").toUpperCase() === String(body.token).toUpperCase().replace(/^#/, "")));
      if (!ord) return sendJson(res, 404, { ok: false, error: "ऑर्डर सापडली नाही" });
      const ordCurVer = getRecordVersion(ord);
      const ordExpVer = extractExpectedVersion(req, body);
      if (ordExpVer !== null && ordExpVer !== ordCurVer) {
        return sendJson(res, 409, buildVersionConflictPayload(
          ordExpVer,
          ordCurVer,
          serializeOrderForRole(ord, "admin", { compact: true }),
          body
        ));
      }
      const base = getPortalBaseUrl(req);
      const trackUrl = base ? `${base}/track?q=${encodeURIComponent(ord.token || "")}` : `/track?q=${encodeURIComponent(ord.token || "")}`;
      if (typeof body.expectedReadyStr === "string" && body.expectedReadyStr.trim()) {
        ord.expectedReadyStr = body.expectedReadyStr.trim().slice(0, 60);
      }
      if (typeof body.status === "string" && ["Accepted", "Processing"].includes(body.status) && ord.status !== "Done") {
        ord.status = body.status;
        ord.statusUpdatedAt = Date.now();
      }
      if (typeof body.statusNote === "string" && body.statusNote.trim()) {
        ord.statusNote = body.statusNote.trim().slice(0, 240);
      }
      if (typeof body.govtAppNo === "string" && body.govtAppNo.trim()) {
        ord.govtAppNo = body.govtAppNo.trim().slice(0, 60);
        if (ord.status !== "Done") ord.status = "Processing";
        ord.statusUpdatedAt = Date.now();
        if (!body.statusNote) {
          ord.statusNote = `🏛️ सरकारी फॉर्म भरला (अर्ज क्र.: ${ord.govtAppNo})${ord.expectedReadyStr ? ` • ${ord.expectedReadyStr}` : ""} — फायनल PDF येणे बाकी`;
        }
        appendAudit(ord, body.by || "Admin", `अर्ज भरला (क्र. ${ord.govtAppNo}) — PDF बाकी`);
        if (ord.mobile) sendCustomerWa(ord.mobile, `🏛️ नमस्कार ${ord.customerName}, तुमच्या *${ord.cardLabel}* (#${ord.token}) चा शासकीय फॉर्म भरला गेला आहे (अर्ज क्र.: *${ord.govtAppNo}*).${ord.expectedReadyStr ? `\n📅 अंदाजे कालावधी: *${ord.expectedReadyStr}*` : ""}\n⏳ फायनल PDF तयार झाल्यावर तुम्हाला लगेच पाठवली जाईल.\n🔍 स्टेटस पहा:\n${trackUrl}`).catch(() => {});
      } else if (body.status === "Processing" && ord.status === "Processing") {
        if (!ord.statusNote) {
          ord.statusNote = `🏛️ सरकारी फॉर्म भरला${ord.expectedReadyStr ? ` (${ord.expectedReadyStr})` : ""} — फायनल PDF येणे बाकी`;
        }
        appendAudit(ord, body.by || "Admin", `अर्ज भरला (${ord.expectedReadyStr || "PDF बाकी"})`);
        if (ord.mobile) sendCustomerWa(ord.mobile, `🏛️ नमस्कार ${ord.customerName}, तुमचा *${ord.cardLabel}* (#${ord.token}) चा फॉर्म भरला आहे.${ord.expectedReadyStr ? `\n📅 फायनल PDF वेळ: *${ord.expectedReadyStr}*` : ""}\n⏳ PDF आल्यावर येथे मिळेल:\n${trackUrl}`).catch(() => {});
      }
      if (typeof body.deliveryStatus === "string" && body.deliveryStatus.trim()) {
        ord.deliveryStatus = body.deliveryStatus.trim();
        const delLbl = ord.deliveryStatus === "handed_over" ? "ग्राहकाने कार्ड/दाखला नेला ✅" : (ord.deliveryStatus === "dispatched" ? "पोस्ट/एजंटकडे पाठवले 🚚" : "केंद्रात तयार ठेवले आहे 📦");
        if (ord.mobile) sendCustomerWa(ord.mobile, `📦 नमस्कार ${ord.customerName}, तुमच्या *${ord.cardLabel}* (#${ord.token}) डिलिव्हरी अपडेट: *${delLbl}*\n🔍 पहा:\n${trackUrl}`).catch(() => {});
      }
      if (body.govtFee != null && !isNaN(Number(body.govtFee))) {
        ord.govtFee = Math.max(0, Math.round(Number(body.govtFee)));
      }
      if (body.dueAmt != null && !isNaN(Number(body.dueAmt))) {
        ord.dueAmt = Math.max(0, Math.round(Number(body.dueAmt)));
        if (ord.dueAmt > 0 && ord.mobile) {
          sendCustomerWa(ord.mobile, `📒 नमस्कार ${ord.customerName}, तुमच्या *${ord.cardLabel}* (#${ord.token}) साठी बाकी रक्कम *₹${ord.dueAmt}* प्रलंबित आहे.\n👇 लिंकवरून भरता येईल:\n${trackUrl}`).catch(() => {});
        }
      }
      if (body.submissionProof && body.submissionProof.dataUrl) {
        ord.submissionProof = {
          name: String(body.submissionProof.name || `GovtReceipt_${ord.token}.jpg`),
          mime: String(body.submissionProof.mime || "image/jpeg"),
          dataUrl: String(body.submissionProof.dataUrl),
          ts: Date.now()
        };
        if (ord.status !== "Done") ord.status = "Processing";
        ord.statusNote = ord.statusNote || "🏛️ सरकारी फॉर्म भरून पावती जोडली — फायनल PDF येणे बाकी ✓";
        if (ord.mobile) sendCustomerWa(ord.mobile, `🏛️ नमस्कार ${ord.customerName}, तुमचा *${ord.cardLabel}* (#${ord.token}) अर्ज शासकीय पोर्टलवर दाखल झाला असून पावती पोर्टलवर जोडली आहे ✓\n🔍 पावती डाउनलोड करा:\n${trackUrl}`).catch(() => {});
      }
      if (Number(body.creditWalletAmt) > 0) {
        const mob = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
        if (mob.length !== 10) return sendJson(res, 400, { ok: false, error: "ग्राहकाचा १० अंकी मोबाईल नंबर नाही" });
        if (!DB.loyaltyPoints || typeof DB.loyaltyPoints !== "object") DB.loyaltyPoints = {};
        const addAmt = Math.min(500, Math.round(Number(body.creditWalletAmt)));
        DB.loyaltyPoints[mob] = Math.min(1000, (Number(DB.loyaltyPoints[mob]) || 0) + addAmt);
        ord.statusNote = `💳 ₹${addAmt} ग्राहकाच्या लॉयल्टी वॉलेटमध्ये जमा केले!`;
        appendAudit(ord, "Admin", `लॉयल्टी वॉलेट +₹${addAmt}`);
        sendCustomerWa(mob, `🎁 नमस्कार ${ord.customerName}, तुमचे *₹${addAmt}* तुमच्या लॉयल्टी वॉलेटमध्ये (मोबाईल: ${mob}) जमा केले आहेत. पुढील कामात ऑटो-सूट मिळेल!\n🌐 ${base || ""}`).catch(() => {});
      }
      if (body.docStatus && typeof body.docStatus === "object") {
        ord.docStatus = Object.assign({}, ord.docStatus || {}, body.docStatus);
        appendAudit(ord, body.by || "Operator", "कागदपत्रे तपासली (Per-Doc Review)");
      }
      if (Array.isArray(body.comboSteps)) {
        ord.comboSteps = body.comboSteps;
        appendAudit(ord, body.by || "Operator", "कॉम्बो पॅक टप्पा अपडेट");
      }
      if (body.otpRequested === true) {
        ord.otpRequested = true;
        ord.otpRequestNote = String(body.otpRequestNote || "कृपया मोबाईलवर आलेला OTP खाली टाका").trim().slice(0, 100);
        ord.customerOtp = "";
        appendAudit(ord, body.by || "Operator", "Live OTP ची विनंती पाठवली");
        if (ord.mobile) sendCustomerWa(ord.mobile, `🔐 नमस्कार ${ord.customerName}, तुमच्या *${ord.cardLabel}* (#${ord.token}) अर्जासाठी आत्ता OTP हवा आहे. फोनवर बोलण्याऐवजी थेट खालील लिंकवर OTP टाका:\n${trackUrl}`).catch(() => {});
      }
      if (typeof body.postTrackingNo === "string" && body.postTrackingNo.trim()) {
        ord.postTrackingNo = body.postTrackingNo.trim().slice(0, 40);
        ord.postCarrier = String(body.postCarrier || "India Post").trim().slice(0, 30);
        ord.deliveryStatus = "dispatched";
        appendAudit(ord, body.by || "Operator", `पोस्ट ट्रॅकिंग जोडले: ${ord.postTrackingNo}`);
        if (ord.mobile) sendCustomerWa(ord.mobile, `🚚 नमस्कार ${ord.customerName}, तुमचा *${ord.cardLabel}* (#${ord.token}) ${ord.postCarrier} ने पाठवला आहे.\n📦 Tracking No: *${ord.postTrackingNo}*\n🔍 ट्रॅक करा:\n${trackUrl}`).catch(() => {});
      }
      if (body.refundInfo && typeof body.refundInfo === "object") {
        ord.refundInfo = { mode: String(body.refundInfo.mode || "upi"), utr: String(body.refundInfo.utr || "").trim(), amt: Math.max(0, Number(body.refundInfo.amt) || ord.rate || 0), ts: Date.now() };
        appendAudit(ord, body.by || "Admin", `रिफंड नोंद ₹${ord.refundInfo.amt} (${ord.refundInfo.mode})`);
        if (ord.mobile) sendCustomerWa(ord.mobile, `💸 नमस्कार ${ord.customerName}, तुमच्या #${ord.token} अर्जाचे *₹${ord.refundInfo.amt}* रिफंड झाले आहेत${ord.refundInfo.utr ? ` (UTR: ${ord.refundInfo.utr})` : ""}.`).catch(() => {});
      }
      if (typeof body.pickupSignature === "string" && body.pickupSignature.startsWith("data:image/")) {
        ord.pickupSignature = body.pickupSignature;
        ord.deliveryStatus = "handed_over";
        ord.deliveredAt = Date.now();
        appendAudit(ord, body.by || "Operator", "ग्राहक पोच सही घेऊन डिलिव्हरी पूर्ण केली");
      }
      if (body.govtChallan && body.govtChallan.dataUrl) {
        ord.govtChallan = { name: String(body.govtChallan.name || `Challan_${ord.token}.pdf`), mime: String(body.govtChallan.mime || "application/pdf"), dataUrl: String(body.govtChallan.dataUrl), ts: Date.now() };
        appendAudit(ord, body.by || "Operator", "शासकीय चलान पावती जोडली");
      }
      ord.version = ordCurVer + 1;
      await saveDb();
      return sendJson(res, 200, { ok: true, version: ord.version, govtAppNo: ord.govtAppNo || "", deliveryStatus: ord.deliveryStatus || "", govtFee: Number(ord.govtFee || 0), dueAmt: Number(ord.dueAmt || 0), hasSubmissionProof: !!(ord.submissionProof && ord.submissionProof.dataUrl), otpRequested: !!ord.otpRequested, postTrackingNo: ord.postTrackingNo || "" });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/claim-order") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 16 * 1024);
      const ord = ORDERS.find((o) => o.id === body.id || (body.token && String(o.token || "").toUpperCase() === String(body.token).toUpperCase().replace(/^#/, "")));
      if (!ord) return sendJson(res, 404, { ok: false, error: "ऑर्डर सापडली नाही" });
      if (body.release) {
        ord.claimedBy = "";
        ord.claimedAt = 0;
        if (typeof body.handoverNote === "string") ord.handoverNote = body.handoverNote.trim().slice(0, 140);
        appendAudit(ord, body.staff || "Operator", `ऑर्डर लॉक सोडला${ord.handoverNote ? " (" + ord.handoverNote + ")" : ""}`);
      } else {
        ord.claimedBy = String(body.staff || "Operator").trim().slice(0, 40);
        ord.claimedAt = Date.now();
        if (typeof body.handoverNote === "string") ord.handoverNote = body.handoverNote.trim().slice(0, 140);
        appendAudit(ord, ord.claimedBy, "अर्ज भरण्यासाठी लॉक घेतला (Claimed)");
      }
      await saveDb();
      return sendJson(res, 200, { ok: true, claimedBy: ord.claimedBy || "", handoverNote: ord.handoverNote || "" });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/accept-edit") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 16 * 1024);
      const ord = ORDERS.find((o) => o.id === body.id);
      if (!ord || !ord.editRequest) return sendJson(res, 404, { ok: false, error: "दुरुस्ती विनंती नाही" });
      ord.editRequest.status = body.reject ? "Rejected" : "Accepted";
      ord.statusNote = body.reject ? ord.statusNote : `✏️ ग्राहकाची माहिती दुरुस्ती स्वीकारली: ${ord.editRequest.note}`;
      appendAudit(ord, body.by || "Admin", `दुरुस्ती विनंती ${ord.editRequest.status}`);
      await saveDb();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/archive-old") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 16 * 1024);
      const days = Math.max(7, Number(body.days) || 90);
      const cutoff = Date.now() - days * 86400000;
      const keep = [], moved = [];
      ORDERS.forEach((o) => {
        if ((o.status === "Done" || o.status === "Rejected") && Number(o.ts || 0) > 0 && Number(o.ts) < cutoff) moved.push(o);
        else keep.push(o);
      });
      if (moved.length) {
        if (!Array.isArray(DB.archivedOrders)) DB.archivedOrders = [];
        DB.archivedOrders.unshift(...moved);
        DB.archivedOrders = DB.archivedOrders.slice(0, 200);
        ORDERS.length = 0;
        ORDERS.push(...keep);
        await saveDb();
      }
      return sendJson(res, 200, { ok: true, archived: moved.length, activeCount: ORDERS.length, archivedCount: (DB.archivedOrders || []).length });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/reports-summary") {
      if (!requireShopPin(req, res)) return;
      const tdy = new Date().toDateString();
      const validOrders = ORDERS.filter((o) => o.status !== "Rejected");
      const todayValid = validOrders.filter((o) => o.ts && new Date(Number(o.ts)).toDateString() === tdy);
      const calcTotals = (arr) => {
        const rev = arr.reduce((s, o) => s + (Number(o.rate) || 0), 0);
        const govt = arr.reduce((s, o) => s + (Number(o.govtFee) || 0), 0);
        return { count: arr.length, revenue: Math.round(rev), govtFee: Math.round(govt), netProfit: Math.round(rev - govt) };
      };
      const payouts = Array.isArray(DB.agentPayouts) ? DB.agentPayouts : [];
      const agentSummary = (Array.isArray(DB.agents) ? DB.agents : []).map((ag) => {
        const code = String(ag.code || "").toUpperCase();
        const mine = validOrders.filter((o) => String(o.agentCode || "").toUpperCase() === code);
        const totalAmt = mine.reduce((s, o) => s + (Number(o.rate) || 0), 0);
        const commEarned = mine.reduce((s, o) => s + (Number(o.agentComm) || Math.round((Number(o.rate) || 0) * ((Number(ag.commissionPct) || 10) / 100))), 0);
        const paidOut = payouts.filter((p) => p.code === code).reduce((s, p) => s + (Number(p.amount) || 0), 0);
        return { code, name: ag.name, mobile: ag.mobile || "", pct: Number(ag.commissionPct) || 10, orders: mine.length, totalAmt: Math.round(totalAmt), commEarned: Math.round(commEarned), paidOut: Math.round(paidOut), pending: Math.max(0, Math.round(commEarned - paidOut)) };
      });
      const vilMap = {};
      validOrders.forEach((o) => {
        const v = String(o.details?.village || "").trim();
        const t = String(o.details?.taluka || "").trim();
        if (!v) return;
        const k = t ? `${v} (${t})` : v;
        if (!vilMap[k]) vilMap[k] = { village: v, taluka: t, total: 0, done: 0 };
        vilMap[k].total++;
        if (o.status === "Done") vilMap[k].done++;
      });
      return sendJson(res, 200, { ok: true, today: calcTotals(todayValid), overall: calcTotals(validOrders), agents: agentSummary, payouts: payouts.slice(0, 40), villages: Object.values(vilMap).sort((a, b) => b.total - a.total).slice(0, 30) });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/agent-payout") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 32 * 1024);
      const code = String(body.code || "").trim().toUpperCase();
      const amount = Math.max(0, Math.round(Number(body.amount) || 0));
      if (!code || amount <= 0) return sendJson(res, 400, { ok: false, error: "एजंट कोड व रक्कम ₹1+ आवश्यक आहे." });
      if (!Array.isArray(DB.agentPayouts)) DB.agentPayouts = [];
      const rec = { id: "pay_" + Date.now(), code, amount, note: String(body.note || "कमिशन सेटलमेंट").trim().slice(0, 80), ts: Date.now() };
      DB.agentPayouts.unshift(rec);
      await saveDb();
      return sendJson(res, 200, { ok: true, payout: rec });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/leads") {
      if (!requireShopPin(req, res)) return;
      const pg = paginateArray(DB.leads, u, 50, 100);
      return sendJson(res, 200, { ok: true, totalCount: pg.totalCount, offset: pg.offset, limit: pg.limit, hasMore: pg.hasMore, nextOffset: pg.nextOffset, leads: pg.items });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/leads") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 16 * 1024);
      const l = (Array.isArray(DB.leads) ? DB.leads : []).find((x) => x.id === body.id);
      const st = String(body.status || "").trim();
      if (l && ROLE_FIELD_PERMISSIONS.admin.writableLeadStatus.has(st)) l.status = st;
      await saveDb();
      return sendJson(res, 200, { ok: true, leads: DB.leads || [] });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/jobs") {
      if (!requireShopPin(req, res)) return;
      const pg = paginateArray((DB.jobs || []).map(serializeJob), u, 20, 50);
      return sendJson(res, 200, { ok: true, totalCount: pg.totalCount, offset: pg.offset, limit: pg.limit, hasMore: pg.hasMore, nextOffset: pg.nextOffset, jobs: pg.items, workerPool: defaultQueueManager.getStats() });
    }

    if (req.method === "GET" && u.pathname.startsWith("/api/admin/jobs/")) {
      if (!requireShopPin(req, res)) return;
      const jid = decodeURIComponent(u.pathname.slice("/api/admin/jobs/".length)).trim();
      const job = (DB.jobs || []).find((x) => x.id === jid);
      if (!job) return sendJson(res, 404, { ok: false, error: "Job not found" });
      return sendJson(res, 200, { ok: true, job: serializeJob(job) });
    }

    if (req.method === "POST" && /^\/api\/admin\/jobs\/[^/]+\/cancel$/.test(u.pathname)) {
      if (!requireShopPin(req, res)) return;
      const jid = decodeURIComponent(u.pathname.split("/")[4] || "").trim();
      const job = (DB.jobs || []).find((x) => x.id === jid);
      if (!job) return sendJson(res, 404, { ok: false, error: "Job not found" });
      const flags = JOB_RUNTIME_FLAGS.get(jid);
      if (flags) flags.cancelled = true;
      if (job.status === "running" || job.status === "queued") {
        job.status = "cancelled";
        job.updatedAt = Date.now();
        await saveDb();
      }
      return sendJson(res, 200, { ok: true, job: serializeJob(job) });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/bulk-orders") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 2 * 1024 * 1024);
      const rows = Array.isArray(body.rows) ? body.rows.slice(0, 100) : [];
      if (!rows.length) return sendJson(res, 400, { ok: false, error: "बल्क यादी रिकामी आहे." });
      const cardsNow = getEffectiveCards();
      const allowPartial = body.allowPartial === true;
      const batchSize = Math.min(25, Math.max(1, Math.floor(Number(body.batchSize) || DEFAULT_DB_BATCH_SIZE)));
      const validateRow = (r, idx) => {
        const name = String(r?.customerName || r?.name || "").trim();
        if (!name) return { ok: false, error: `ओळ ${idx + 1}: ग्राहकाचे नाव रिकामे आहे.` };
        const rawRate = r?.rate != null && r?.rate !== "" ? Number(r.rate) : Number(cardsNow[0]?.rate ?? 50);
        if (!Number.isFinite(rawRate) || rawRate < 0) return { ok: false, error: `ओळ ${idx + 1}: दर अवैध किंवा ऋण आहे.` };
        return { ok: true, name, rawRate };
      };
      if (!allowPartial) {
        for (const [idx, r] of rows.entries()) {
          const chk = validateRow(r, idx);
          if (!chk.ok && chk.error.includes("दर अवैध")) {
            return sendJson(res, 400, { ok: false, error: chk.error });
          }
        }
      }
      const makeOrderFromRow = (r, idx) => {
        const chk = validateRow(r, idx);
        if (!chk.ok) return { ok: false, error: chk.error, ref: String(r?.mobile || r?.name || "") };
        const name = chk.name;
        const card = cardsNow.find((c) => c.id === r.cardType || c.lbl === r.cardType) || cardsNow.find((c) => c.id === body.defaultCardType) || cardsNow[0];
        const rawRate = r.rate != null && r.rate !== "" ? Number(r.rate) : Number(card?.rate ?? 50);
        const mob = String(r.mobile || "").replace(/\D/g, "").slice(-10);
        const token = genWebToken();
        return {
          ok: true,
          order: {
            id: "web_" + Date.now() + "_b" + idx,
            token,
            requestMode: "no_pdf",
            cardType: card?.id || "income",
            subOptId: "",
            cardLabel: String(r.cardLabel || card?.lbl || "ऑनलाईन सेवा"),
            rate: rawRate,
            customerName: name,
            mobile: mob,
            payMethod: "CAMP_BULK",
            utr: "CAMP",
            razorpayVerified: true,
            fileName: "Bulk Camp Import",
            expectedReadyStr: computeExpectedReadyStr(card?.id || "income", "no_pdf"),
            details: {
              aadhaarNo: String(r.aadhaarNo || "").replace(/\D/g, ""),
              district: String(r.district || "").trim(),
              taluka: String(r.taluka || "").trim(),
              village: String(r.village || "").trim(),
              gatNo: String(r.gatNo || "").trim(),
              docNo: String(r.gatNo || "").trim()
            },
            status: "Pending",
            statusNote: "कॅम्प / शाळा बल्क यादीतून नोंदवली आहे",
            ts: Date.now()
          }
        };
      };

      const wantAsync = u.searchParams.get("async") === "1" || body.async === true;
      if (wantAsync) {
        const sloNow = getSloStatus();
        if (sloNow.pauseNonEssentialJobs && body.forceDuringFreeze !== true) {
          return sendJson(res, 503, { ok: false, code: "SLO_BUDGET_EXHAUSTED", slo: sloNow, error: "⚠️ ३०-दिवसांचे Error Budget संपल्यामुळे तात्पुरते गैर-अत्यावश्यक बल्क जॉब्स थांबवले आहेत — आधी त्रुटी दुरुस्त करा." });
        }
        const bulkIdemKey = String(req.headers["x-idempotency-key"] || body.idempotencyKey || "").trim() || ("bulk_" + crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex").slice(0, 24));
        const { job, deduplicated } = defaultQueueManager.enqueue("bulk_orders", rows.length, async (activeJob, flags) => {
          const batchRes = await executeBatchWrites(rows, (r, i) => {
            const built = makeOrderFromRow(r, i);
            if (!built.ok) return built;
            const ord = built.order;
            ord.id = `web_bulk_${activeJob.id}_${i}`;
            if (!ORDERS.some((x) => x.id === ord.id)) {
              ORDERS.unshift(ord);
            }
            activeJob.processed = i + 1;
            activeJob.count = (activeJob.count || 0) + 1;
            activeJob.updatedAt = Date.now();
            return { ok: true, item: { id: ord.id, token: ord.token, customerName: ord.customerName } };
          }, {
            batchSize,
            allowPartial: true,
            stopIfFn: () => !!flags?.cancelled,
            commitChunkFn: async () => { await saveDb(); }
          });
          return { count: batchRes.succeededCount, failedCount: batchRes.failedCount, failedRows: batchRes.failedRows, batchesExecuted: batchRes.batchesExecuted };
        }, { idempotencyKey: bulkIdemKey });
        await saveDb();
        return sendJson(res, 202, { ok: true, async: true, deduplicated, jobId: job.id, job: serializeJob(job), workerPool: defaultQueueManager.getStats() });
      }

      const batchRes = await executeBatchWrites(rows, (r, idx) => {
        const built = makeOrderFromRow(r, idx);
        if (!built.ok) return built;
        const ord = built.order;
        ORDERS.unshift(ord);
        return { ok: true, item: { id: ord.id, token: ord.token, customerName: ord.customerName } };
      }, {
        batchSize,
        allowPartial,
        commitChunkFn: async () => { await saveDb(); }
      });
      if (batchRes.succeededCount === 0 && batchRes.failedCount > 0) {
        return sendJson(res, 400, { ok: false, error: batchRes.failedRows[0]?.error || "बल्क यादीत वैध नोंदी नाहीत.", failedRows: batchRes.failedRows });
      }
      return sendJson(res, 200, {
        ok: true,
        count: batchRes.succeededCount,
        created: batchRes.succeeded,
        failedCount: batchRes.failedCount,
        failedRows: batchRes.failedRows,
        batchSize: batchRes.batchSize,
        batchesExecuted: batchRes.batchesExecuted
      });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/metrics") {
      if (!requireShopPin(req, res)) return;
      return sendJson(res, 200, { ok: true, ...getRouteLatencySummary() });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/slo") {
      if (!requireShopPin(req, res)) return;
      return sendJson(res, 200, getSloStatus());
    }

    if (req.method === "POST" && u.pathname === "/api/admin/slo/reset") {
      if (!requireShopPin(req, res)) return;
      resetSloWindow();
      return sendJson(res, 200, getSloStatus());
    }

    if (req.method === "POST" && u.pathname === "/api/admin/scan-quarantine") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 16 * 1024);
      const qid = String(body.quarantineId || "").trim();
      const qRec = DB.uploadQuarantine && DB.uploadQuarantine[qid];
      if (!qRec) return sendJson(res, 404, { ok: false, error: "Quarantine record not found" });
      const scanRes = scanQuarantinedUpload(qid);
      const ord = ORDERS.find((x) => x.id === qRec.ownerId);
      if (ord && ord.readyFile && ord.readyFile.quarantineId === qid) {
        if (scanRes.ok) {
          ord.readyFile.scanStatus = "clean";
          ord.readyFile.dataUrl = scanRes.dataUrl;
          ord.readyFile.sha256 = scanRes.sha256;
        } else {
          ord.readyFile.scanStatus = "blocked";
          ord.readyFile.dataUrl = "";
          ord.readyFile.threat = scanRes.threat;
        }
      }
      await saveDb();
      return sendJson(res, scanRes.ok ? 200 : 422, { ok: scanRes.ok, quarantineId: qid, scanStatus: scanRes.scanStatus, threat: scanRes.threat || "" });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/access-audit") {
      if (!requireShopPin(req, res)) return;
      return sendJson(res, 200, getMinimumAccessReport());
    }

    if (req.method === "GET" && u.pathname === "/api/admin/security") {
      if (!requireShopPin(req, res)) return;
      const secCfg = getSecurityConfig();
      const csCfg = getCrowdSecLapiConfig();
      const now = Date.now();
      const activeAutoBans = [];
      for (const [ip, row] of WAF_AUTOBAN_MAP.entries()) {
        if (row && now < row.until) activeAutoBans.push({ ip, until: row.until, reason: row.reason || "WAF Auto-Ban", source: "waf_autoban" });
      }
      const manualBans = Object.entries(secCfg.blockedIps || {})
        .filter(([, row]) => row && (!row.until || now < Number(row.until)))
        .map(([ip, row]) => ({ ip, until: Number(row.until || 0), reason: row.reason || "Manual Ban", ts: Number(row.ts || 0), source: "manual" }));
      return sendJson(res, 200, {
        ok: true,
        wafMode: secCfg.wafMode,
        challengeTitle: secCfg.challengeTitle,
        challengeSubtitle: secCfg.challengeSubtitle,
        allowIps: secCfg.allowIps,
        crowdsec: { enabled: csCfg.enabled, mode: csCfg.mode, cacheSize: CROWDSEC_DECISION_CACHE.size },
        suspiciousCount: BOT_SUSPICION_MAP.size,
        activeBans: [...manualBans, ...activeAutoBans],
        events: SECURITY_EVENTS.slice(0, 40)
      });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/security/ban") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 16 * 1024);
      const ip = String(body.ip || "").trim().slice(0, 64);
      const action = String(body.action || "ban").trim().toLowerCase();
      if (!DB.meta.securityCfg || typeof DB.meta.securityCfg !== "object") DB.meta.securityCfg = {};
      if (!DB.meta.securityCfg.blockedIps || typeof DB.meta.securityCfg.blockedIps !== "object") DB.meta.securityCfg.blockedIps = {};
      if (action === "clear_auto") {
        WAF_AUTOBAN_MAP.clear();
        BOT_SUSPICION_MAP.clear();
        CROWDSEC_DECISION_CACHE.clear();
        recordSecurityEvent("admin_clear_auto", getClientIp(req), "Cleared auto-bans & suspicion cache", u.pathname, "cleared");
        return sendJson(res, 200, { ok: true, cleared: true });
      }
      if (!ip || ip.length < 3 || !/^[0-9a-fA-F.:]+$/.test(ip)) {
        return sendJson(res, 400, { ok: false, error: "कृपया वैध IP पत्ता टाका (उदा. 203.0.113.10)." });
      }
      if (action === "unban") {
        delete DB.meta.securityCfg.blockedIps[ip];
        WAF_AUTOBAN_MAP.delete(ip);
        BOT_SUSPICION_MAP.delete(ip);
        CROWDSEC_DECISION_CACHE.delete(ip);
        recordSecurityEvent("admin_unban", ip, "Unbanned by Admin", u.pathname, "unbanned");
        await saveDb();
        return sendJson(res, 200, { ok: true, ip, action: "unban" });
      }
      const ttlMins = Math.max(0, Math.min(43200, Number(body.ttlMins) || 0));
      const until = ttlMins > 0 ? (Date.now() + ttlMins * 60 * 1000) : 0;
      const reason = String(body.reason || "Admin Manual IP Block").trim().slice(0, 120);
      DB.meta.securityCfg.blockedIps[ip] = { reason, ts: Date.now(), until };
      recordSecurityEvent("admin_ban", ip, reason, u.pathname, "banned");
      await saveDb();
      return sendJson(res, 200, { ok: true, ip, action: "ban", until });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/security/config") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 16 * 1024);
      if (!DB.meta.securityCfg || typeof DB.meta.securityCfg !== "object") DB.meta.securityCfg = {};
      if (["enforce", "challenge", "monitor"].includes(body.wafMode)) DB.meta.securityCfg.wafMode = body.wafMode;
      if (typeof body.challengeTitle === "string" && body.challengeTitle.trim()) {
        DB.meta.securityCfg.challengeTitle = body.challengeTitle.trim().slice(0, 120);
      }
      if (typeof body.challengeSubtitle === "string" && body.challengeSubtitle.trim()) {
        DB.meta.securityCfg.challengeSubtitle = body.challengeSubtitle.trim().slice(0, 260);
      }
      if (typeof body.allowIps === "string") {
        DB.meta.securityCfg.allowIps = body.allowIps.split(/[\s,]+/).map((s) => s.trim()).filter((s) => /^[0-9a-fA-F.:]{3,64}$/.test(s)).slice(0, 50);
      }
      await saveDb();
      return sendJson(res, 200, { ok: true, security: getSecurityConfig() });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/encryption-status") {
      if (!requireShopPin(req, res)) return;
      return sendJson(res, 200, { ok: true, ...getEncryptionKeyStatus() });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/rotate-encryption-key") {
      if (!requireShopPin(req, res)) return;
      const rot = rotateEncryptionKey(Date.now(), { reason: "admin_manual_rotation" });
      await saveDb();
      return sendJson(res, 200, { ok: true, activeKid: rot.activeKid, ...getEncryptionKeyStatus() });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/backup-now") {
      if (!requireShopPin(req, res)) return;
      const bkp = await runDailyBackupOnce({ force: true });
      return sendJson(res, 200, bkp);
    }

    if (req.method === "POST" && u.pathname === "/api/admin/backup-telegram") {
      if (!requireShopPin(req, res)) return;
      const wa = getWaCreds();
      const summary = {
        ts: new Date().toISOString(),
        shop: DB.meta.shop || SHOP_NAME,
        ratesCount: Object.keys(DB.rates || {}).length,
        ordersCount: ORDERS.length,
        agentsCount: (DB.agents || []).length,
        vaultMobiles: Object.keys(DB.vault || {}).length,
        recentOrders: ORDERS.slice(0, 40).map((o) => ({ token: o.token, name: o.customerName, mob: o.mobile, svc: o.cardLabel, rate: o.rate, st: o.status, ts: o.ts }))
      };
      if (!wa.tgBotToken || !wa.tgChatId) return sendJson(res, 400, { ok: false, error: "प्रथम सेटिंग्जमध्ये Telegram Bot Token व Chat ID सेव्ह करा.", summary });
      const msgTxt = `💾 *Parth Online Seva — Cloud Backup Snapshot*\n🕒 ${summary.ts}\n📦 Orders: ${summary.ordersCount} | 👥 Agents: ${summary.agentsCount} | 🗄️ Vault Users: ${summary.vaultMobiles}\n\`\`\`json\n${JSON.stringify(summary.recentOrders.slice(0, 8), null, 2).slice(0, 2800)}\n\`\`\``;
      const wantAsync = u.searchParams.get("async") === "1";
      if (wantAsync) {
        const tgIdemKey = String(req.headers["x-idempotency-key"] || "").trim() || ("tg_" + Math.floor(Date.now() / 10000));
        const { job, deduplicated } = defaultQueueManager.enqueue("backup_telegram", 0, async (activeJob, flags) => {
          if (flags?.cancelled) return { count: 0 };
          await notifyOwnerText("Parth Cloud Backup", msgTxt);
          return { count: summary.ordersCount };
        }, { idempotencyKey: tgIdemKey });
        await saveDb();
        return sendJson(res, 202, { ok: true, async: true, deduplicated, jobId: job.id, job: serializeJob(job), workerPool: defaultQueueManager.getStats() });
      }
      await notifyOwnerText("Parth Cloud Backup", msgTxt);
      return sendJson(res, 200, { ok: true, count: summary.ordersCount });
    }

    sendJson(res, 404, { ok: false, code: "NOT_FOUND", error: "ही विनंती किंवा पान उपलब्ध नाही." });
  } catch (err) {
    if (res.headersSent || res.writableEnded) return;
    if (err && (err.code === "REQUEST_DEADLINE_EXCEEDED" || err.isDeadlineExceeded || err.isTimeout)) {
      return sendJson(res, 504, { ok: false, code: "REQUEST_DEADLINE_EXCEEDED", correlationId: req._cid || "", error: "विनंतीची वेळ संपली आहे — कृपया पुन्हा प्रयत्न करा." });
    }
    if (err && (err.statusCode === 413 || err.code === "PAYLOAD_TOO_LARGE")) {
      return sendJson(res, 413, { ok: false, code: "PAYLOAD_TOO_LARGE", error: "पाठवलेली फाईल किंवा डेटा मर्यादेपेक्षा खूप मोठा आहे." });
    }
    if (err && (err.statusCode === 403 || err.code === "WAF_BLOCKED")) {
      return sendJson(res, 403, { ok: false, code: err.code || "WAF_BLOCKED", error: err.message || "असुरक्षित विनंती नाकारली आहे." });
    }
    if (err && (err.statusCode === 400 || err.code === "BAD_JSON" || err instanceof SyntaxError)) {
      return sendJson(res, 400, { ok: false, code: "BAD_JSON", error: "अवैध JSON डेटा फॉरमॅट." });
    }
    const safePath = String(req.url || "/").split("?")[0].slice(0, 80);
    const safeMsg = sanitizeDiagStr(err?.message || "Unhandled error");
    logStructured("error", "http.unhandled_error", { method: req.method || "GET", path: safePath, status: 500, error: safeMsg }, req);
    sendJson(res, 500, { ok: false, code: "INTERNAL_ERROR", correlationId: req._cid || "", error: "सर्व्हरमध्ये तात्पुरती त्रुटी आली आहे. कृपया पुन्हा प्रयत्न करा." });
  }
  }, req.headers["traceparent"], { deadlineAt, abortCtrl: reqAbortCtrl, res });
});

const BACKUP_SENSITIVE_META_KEYS = ["razorpayKeySecret", "waToken", "waCallMeBotKey", "textMeBotKey", "greenApiToken", "tgBotToken"];
function buildFullBackupPayload() {
  const safeMeta = {};
  for (const [k, v] of Object.entries(DB.meta || {})) {
    if (!BACKUP_SENSITIVE_META_KEYS.includes(k)) safeMeta[k] = v;
  }
  const snap = {
    version: 1,
    createdAt: new Date().toISOString(),
    shop: DB.meta.shop || SHOP_NAME,
    data: {
      meta: safeMeta,
      rates: DB.rates || {},
      customCards: Array.isArray(DB.customCards) ? DB.customCards : [],
      customSubOpts: (DB.customSubOpts && typeof DB.customSubOpts === "object") ? DB.customSubOpts : {},
      hiddenIds: Array.isArray(DB.hiddenIds) ? DB.hiddenIds : [],
      serviceOverrides: (DB.serviceOverrides && typeof DB.serviceOverrides === "object") ? DB.serviceOverrides : {},
      agents: Array.isArray(DB.agents) ? DB.agents : [],
      refCredits: DB.refCredits || {},
      loyaltyPoints: DB.loyaltyPoints || {},
      trackPins: DB.trackPins || {},
      couponUsage: DB.couponUsage || {},
      agentPayouts: Array.isArray(DB.agentPayouts) ? DB.agentPayouts : [],
      leads: Array.isArray(DB.leads) ? DB.leads : [],
      orders: Array.isArray(DB.orders) ? DB.orders : [],
      archivedOrders: Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [],
      vault: DB.vault || {},
      feedbacks: Array.isArray(DB.feedbacks) ? DB.feedbacks : [],
      upiReceipts: Array.isArray(DB.upiReceipts) ? DB.upiReceipts : []
    }
  };
  const jsonBuf = Buffer.from(JSON.stringify(snap), "utf8");
  const gzBuf = zlib.gzipSync(jsonBuf, { level: 6 });
  const checksum = crypto.createHash("sha256").update(gzBuf).digest("hex");
  return { snap, jsonBuf, gzBuf, checksum };
}

function postRawBuffer(urlStr, buf, headers = {}, timeoutMs = 15000) {
  return new Promise((resolve) => {
    try {
      const u = new URL(urlStr);
      const lib = u.protocol === "http:" ? http : https;
      const req = lib.request({
        hostname: u.hostname,
        port: u.port || (u.protocol === "http:" ? 80 : 443),
        path: u.pathname + u.search,
        method: "POST",
        headers: { "Content-Length": buf.length, ...headers },
        timeout: timeoutMs
      }, (r) => {
        const ch = [];
        r.on("data", (d) => ch.push(d));
        r.on("end", () => resolve({ ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, text: Buffer.concat(ch).toString("utf8").slice(0, 120) }));
      });
      req.on("error", (e) => resolve({ ok: false, status: 0, text: sanitizeDiagStr(e.message) }));
      req.on("timeout", () => { try { req.destroy(); } catch {} resolve({ ok: false, status: 0, text: "timeout" }); });
      req.write(buf);
      req.end();
    } catch (e) {
      resolve({ ok: false, status: 0, text: sanitizeDiagStr(e.message) });
    }
  });
}

function sendTelegramDocument(token, chatId, filename, fileBuf, caption = "") {
  if (!token || !chatId || !fileBuf?.length) return Promise.resolve({ ok: false, detail: "Telegram: missing config" });
  const boundary = "----ParthBkp" + crypto.randomBytes(8).toString("hex");
  const headParts = [
    `--${boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n`,
    caption ? `--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\n${caption}\r\n` : "",
    `--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="${filename}"\r\nContent-Type: application/gzip\r\n\r\n`
  ].join("");
  const body = Buffer.concat([Buffer.from(headParts, "utf8"), fileBuf, Buffer.from(`\r\n--${boundary}--\r\n`, "utf8")]);
  return httpReqResult("TelegramDoc", {
    hostname: "api.telegram.org",
    path: `/bot${token}/sendDocument`,
    method: "POST",
    headers: { "Content-Type": `multipart/form-data; boundary=${boundary}`, "Content-Length": body.length }
  }, body);
}

async function runDailyBackupOnce(opts = {}) {
  const now = Date.now();
  const lastAt = Number(DB.meta.lastDailyBackupAt || 0);
  if (!opts.force && lastAt > 0 && (now - lastAt) < 24 * 60 * 60 * 1000) {
    return { ok: true, skipped: true, lastDailyBackup: DB.meta.lastDailyBackup || null };
  }
  const { gzBuf, checksum } = buildFullBackupPayload();
  const dayKey = new Date(now).toISOString().slice(0, 10);
  const filename = `parth-backup-${dayKey}.json.gz`;
  const targets = [];

  const webhookUrl = String(opts.webhookUrl ?? process.env.BACKUP_WEBHOOK_URL ?? "").trim();
  const webhookTok = String(opts.webhookToken ?? process.env.BACKUP_WEBHOOK_TOKEN ?? "").trim();
  if (webhookUrl) {
    const hdrs = {
      "Content-Type": "application/gzip",
      "X-Backup-Filename": filename,
      "X-Backup-Checksum-Sha256": checksum
    };
    if (webhookTok) hdrs.Authorization = `Bearer ${webhookTok}`;
    const wr = await postRawBuffer(webhookUrl, gzBuf, hdrs);
    targets.push({ name: "webhook", ok: wr.ok, status: wr.status });
  }

  const backupDir = String(opts.backupDir ?? process.env.BACKUP_DIR ?? "").trim();
  if (backupDir && path.resolve(backupDir) !== path.resolve(DATA_DIR)) {
    try {
      fs.mkdirSync(backupDir, { recursive: true });
      fs.writeFileSync(path.join(backupDir, filename), gzBuf);
      const keepDays = Math.max(2, Number(process.env.BACKUP_RETENTION_DAYS) || 7);
      const files = fs.readdirSync(backupDir).filter((f) => /^parth-backup-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(f)).sort();
      while (files.length > keepDays) {
        try { fs.unlinkSync(path.join(backupDir, files.shift())); } catch {}
      }
      targets.push({ name: "backup_dir", ok: true, filename });
    } catch (e) {
      targets.push({ name: "backup_dir", ok: false, error: sanitizeDiagStr(e.message) });
    }
  }

  const wa = getWaCreds();
  if (!opts.skipTelegram && wa.tgBotToken && wa.tgChatId) {
    const tg = await sendTelegramDocument(wa.tgBotToken, wa.tgChatId, filename, gzBuf, `💾 Daily Backup ${dayKey} (${checksum.slice(0, 12)})`);
    targets.push({ name: "telegram_doc", ok: tg.ok });
  }

  if (!opts.skipCloudDb && getCloudDbKind() !== "local") {
    const payload = { createdAt: dayKey, checksum, gzBase64: gzBuf.toString("base64") };
    const r1 = await cloudDbSet(`parth_daily_backup_${dayKey}`, payload);
    const r2 = await cloudDbSet("parth_daily_backup_latest", payload);
    targets.push({ name: "cloud_db", ok: !!(r1.ok && r2.ok) });
  }

  const anyOk = targets.some((t) => t.ok);
  DB.meta.lastDailyBackupAt = now;
  DB.meta.lastDailyBackup = { ts: now, dayKey, ok: anyOk, checksum, bytes: gzBuf.length, targets };
  if (anyOk && !opts.skipSave) await saveDb();
  return { ok: anyOk || targets.length === 0, skipped: false, checksum, bytes: gzBuf.length, filename, targets };
}

function restoreBackupToTestDb(rawOrGzBuf, targetDbFile, expectedChecksum = "") {
  const buf = Buffer.isBuffer(rawOrGzBuf) ? rawOrGzBuf : Buffer.from(String(rawOrGzBuf || ""), "utf8");
  if (expectedChecksum) {
    const actual = crypto.createHash("sha256").update(buf).digest("hex");
    if (!safeEqualStr(actual, expectedChecksum)) {
      throw new Error("Backup checksum mismatch");
    }
  }
  const isGz = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  const jsonText = (isGz ? zlib.gunzipSync(buf) : buf).toString("utf8");
  const parsed = JSON.parse(jsonText);
  if (!parsed || parsed.version !== 1 || !parsed.data || !Array.isArray(parsed.data.orders)) {
    throw new Error("Invalid backup snapshot format");
  }
  const absTarget = path.resolve(targetDbFile);
  if (absTarget === path.resolve(DB_FILE)) {
    throw new Error("Refusing to overwrite live DB_FILE directly during verification");
  }
  fs.mkdirSync(path.dirname(absTarget), { recursive: true });
  fs.writeFileSync(absTarget, JSON.stringify(parsed.data, null, 2), "utf8");
  const readBack = JSON.parse(fs.readFileSync(absTarget, "utf8"));
  return {
    ok: true,
    targetDbFile: absTarget,
    ordersCount: Array.isArray(readBack.orders) ? readBack.orders.length : 0,
    ratesCount: Object.keys(readBack.rates || {}).length,
    agentsCount: Array.isArray(readBack.agents) ? readBack.agents.length : 0,
    trackPinsCount: Object.keys(readBack.trackPins || {}).length
  };
}

const PITR_RETENTION_DAYS = Math.max(7, Number(process.env.PITR_RETENTION_DAYS) || 7);
let pitrSeq = 0;
function getDefaultPitrDir() {
  const custom = String(process.env.PITR_DIR || "").trim();
  if (custom) return custom;
  const bkp = String(process.env.BACKUP_DIR || "").trim();
  return bkp ? path.join(bkp, "pitr") : path.join(DATA_DIR, "pitr");
}
function pruneOldPitrFiles(dir, nowTs) {
  try {
    const cutoffMs = nowTs - (PITR_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const cutoffDay = new Date(cutoffMs).toISOString().slice(0, 10);
    for (const f of fs.readdirSync(dir)) {
      const bm = f.match(/^base-(\d+)\.json\.gz$/);
      if (bm && Number(bm[1]) < cutoffMs) {
        try { fs.unlinkSync(path.join(dir, f)); } catch {}
        continue;
      }
      const wm = f.match(/^wal-(\d{4}-\d{2}-\d{2})\.ndjson$/);
      if (wm && wm[1] < cutoffDay) {
        try { fs.unlinkSync(path.join(dir, f)); } catch {}
      }
    }
  } catch {}
}
function recordPitrChange(opts = {}) {
  try {
    const dir = path.resolve(opts.pitrDir || getDefaultPitrDir());
    const nowTs = Math.max(1, Math.floor(Number(opts.ts) || Date.now()));
    fs.mkdirSync(dir, { recursive: true });
    const { gzBuf, checksum } = buildFullBackupPayload();
    const existingBases = fs.readdirSync(dir)
      .map((f) => { const m = f.match(/^base-(\d+)\.json\.gz$/); return m ? { file: f, ts: Number(m[1]) } : null; })
      .filter(Boolean)
      .sort((a, b) => a.ts - b.ts);
    const latestBase = existingBases[existingBases.length - 1];
    if (opts.forceBaseSnapshot || !latestBase || (nowTs - latestBase.ts) >= 24 * 60 * 60 * 1000) {
      fs.writeFileSync(path.join(dir, `base-${nowTs}.json.gz`), gzBuf);
    }
    const dayKey = new Date(nowTs).toISOString().slice(0, 10);
    const walEntry = {
      ts: nowTs,
      iso: new Date(nowTs).toISOString(),
      seq: ++pitrSeq,
      sha256: checksum,
      stateGzB64: gzBuf.toString("base64")
    };
    fs.appendFileSync(path.join(dir, `wal-${dayKey}.ndjson`), JSON.stringify(walEntry) + "\n", "utf8");
    pruneOldPitrFiles(dir, nowTs);
    return { ok: true, dir, ts: nowTs, seq: walEntry.seq, sha256: checksum };
  } catch (e) {
    return { ok: false, error: sanitizeDiagStr(e?.message || "pitr_write_err") };
  }
}
function restoreToPointInTime(pitrDir, targetTimeInput, targetDbFile) {
  const startHr = process.hrtime.bigint();
  const absDir = path.resolve(pitrDir || getDefaultPitrDir());
  const absTarget = path.resolve(targetDbFile);
  if (absTarget === path.resolve(DB_FILE)) {
    throw new Error("Refusing to overwrite live DB_FILE during point-in-time recovery");
  }
  const parsedTs = typeof targetTimeInput === "number" ? targetTimeInput : Date.parse(String(targetTimeInput || ""));
  if (!Number.isFinite(parsedTs) || parsedTs <= 0) {
    throw new Error("Invalid target timestamp for point-in-time recovery");
  }
  if (!fs.existsSync(absDir)) {
    throw new Error(`PITR directory not found: ${absDir}`);
  }
  const allFiles = fs.readdirSync(absDir);
  const bases = allFiles
    .map((f) => { const m = f.match(/^base-(\d+)\.json\.gz$/); return m ? { file: f, ts: Number(m[1]) } : null; })
    .filter((b) => b && b.ts <= parsedTs)
    .sort((a, b) => a.ts - b.ts);
  const chosenBase = bases[bases.length - 1] || null;
  let stateData = null;
  let baseTs = 0;
  if (chosenBase) {
    const rawGz = fs.readFileSync(path.join(absDir, chosenBase.file));
    const snap = JSON.parse(zlib.gunzipSync(rawGz).toString("utf8"));
    if (!snap || snap.version !== 1 || !snap.data) throw new Error("Corrupt PITR base snapshot");
    stateData = snap.data;
    baseTs = chosenBase.ts;
  }

  const walFiles = allFiles.filter((f) => /^wal-\d{4}-\d{2}-\d{2}\.ndjson$/.test(f)).sort();
  const entries = [];
  for (const wf of walFiles) {
    const lines = fs.readFileSync(path.join(absDir, wf), "utf8").split(/\r?\n/).filter(Boolean);
    for (const ln of lines) {
      try {
        const rec = JSON.parse(ln);
        if (rec && Number(rec.ts) >= baseTs && Number(rec.ts) <= parsedTs && rec.stateGzB64) {
          entries.push(rec);
        }
      } catch {}
    }
  }
  entries.sort((a, b) => (Number(a.ts) - Number(b.ts)) || (Number(a.seq) - Number(b.seq)));
  for (const rec of entries) {
    const gz = Buffer.from(rec.stateGzB64, "base64");
    const actualSha = crypto.createHash("sha256").update(gz).digest("hex");
    if (rec.sha256 && !safeEqualStr(actualSha, rec.sha256)) {
      throw new Error(`WAL entry checksum mismatch at seq ${rec.seq}`);
    }
    const snap = JSON.parse(zlib.gunzipSync(gz).toString("utf8"));
    if (snap && snap.version === 1 && snap.data) stateData = snap.data;
  }
  if (!stateData) {
    throw new Error(`No base snapshot or WAL history available at or before ${new Date(parsedTs).toISOString()}`);
  }
  fs.mkdirSync(path.dirname(absTarget), { recursive: true });
  fs.writeFileSync(absTarget, JSON.stringify(stateData, null, 2), "utf8");
  const durationMs = Number(((Number(process.hrtime.bigint() - startHr)) / 1e6).toFixed(2));
  return {
    ok: true,
    targetDbFile: absTarget,
    restoredTs: parsedTs,
    restoredToIso: new Date(parsedTs).toISOString(),
    baseSnapshotFile: chosenBase ? chosenBase.file : null,
    replayedWalCount: entries.length,
    durationMs,
    ordersCount: Array.isArray(stateData.orders) ? stateData.orders.length : 0,
    ratesCount: Object.keys(stateData.rates || {}).length,
    agentsCount: Array.isArray(stateData.agents) ? stateData.agents.length : 0
  };
}

function scheduleDailyBackup() {
  const t1 = setTimeout(() => { runDailyBackupOnce().catch(() => {}); }, 30000);
  if (typeof t1.unref === "function") t1.unref();
  const t2 = setInterval(() => { runDailyBackupOnce().catch(() => {}); }, 6 * 60 * 60 * 1000);
  if (typeof t2.unref === "function") t2.unref();
}

function installGracefulShutdown(httpServer, graceMs = 5000) {
  let closing = false;
  const shutdown = (signal) => {
    if (closing) return;
    closing = true;
    logStructured("info", "server.draining", { signal, graceMs });
    const forceTimer = setTimeout(() => {
      try { httpServer.closeAllConnections?.(); } catch {}
      process.exit(0);
    }, graceMs);
    if (typeof forceTimer.unref === "function") forceTimer.unref();
    try {
      httpServer.close(() => {
        clearTimeout(forceTimer);
        logStructured("info", "server.stopped", { signal });
        process.exit(0);
      });
    } catch {
      clearTimeout(forceTimer);
      process.exit(0);
    }
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

if (require.main === module) {
  server.listen(PORT, () => logStructured("info", "server.started", { port: PORT }));
  installGracefulShutdown(server);
  scheduleDailyBackup();
}

module.exports = { server, ORDERS, hashSecretPin, verifySecretPin, buildFullBackupPayload, runDailyBackupOnce, restoreBackupToTestDb, recordPitrChange, restoreToPointInTime, getRemainingDeadlineMs, isRequestAborted, setLogSink, logStructured, recordRouteLatency, getRouteLatencySummary, REDIS_CACHE_KEYS, REDIS_CACHE_TTLS, redisCacheGet, redisCacheSetEx, redisCacheDel, invalidatePublicReadCache, ROLE_FIELD_PERMISSIONS, pickAllowedFields, serializeOrderForRole, QUEUE_LIMITS, createQueueWorkerManager, defaultQueueManager, SERVICE_ACCESS_MATRIX, getMinimumAccessReport, encryptSensitiveValue, decryptSensitiveValue, rotateEncryptionKey, getEncryptionKeyStatus, scanUploadBuffer, quarantineUploadFile, scanQuarantinedUpload, issueBotPuzzle, verifyBotPuzzle, SLO_POLICY, recordSloOutcome, getSloStatus, resetSloWindow, DEFAULT_DB_BATCH_SIZE, executeBatchWrites };
