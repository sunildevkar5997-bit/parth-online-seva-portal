"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT) || 3000;
const SHOP_NAME = process.env.SHOP_NAME || "PARTH ONLINE SEVA";
const SHOP_UPI = process.env.SHOP_UPI || "";
const SHOP_PHONE = process.env.SHOP_PHONE || "";
const SHOP_ADDR = process.env.SHOP_ADDRESS || "महा-ई-सेवा केंद्र व CSC सेंटर";
const SHOP_MAP_URL = process.env.SHOP_MAP_URL || "";
const SHOP_BANNER = process.env.SHOP_BANNER || "📢 ताज्या सेवा: नवीन/दुरुस्ती PAN • Voter मो. बदल • ७/१२ गाव यादी • आधार पत्ता बदल • दाखले";
const SHOP_PIN = process.env.SHOP_PIN || "4321";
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
      "आधार कार्ड",
      "जमीन ७/१२ गट नंबर",
      "आधार लिंक मोबाईल (OTP)"
    ],
    "docSlots": [
      {
        "k": "आधार",
        "l": "🪪 आधार कार्ड *"
      },
      {
        "k": "७-१२",
        "l": "📜 जमीन ७/१२ / ८-अ *"
      },
      {
        "k": "फोटो",
        "l": "📷 पासपोर्ट फोटो *"
      }
    ],
    "subOpts": [
      {
        "sid": "new",
        "lbl": "🆕 नवीन Farmer ID",
        "rate": 50,
        "mode": "no_pdf",
        "feeNote": "Agristack नवीन शेतकरी नोंदणी व कार्ड",
        "docs": [
          "आधार कार्ड व लिंक मोबाईल OTP",
          "जमीन ७/१२ सर्व्हे/गट क्र.",
          "शेतकऱ्याचा फोटो"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
          },
          {
            "k": "७-१२",
            "l": "📜 जमीन ७/१२ / ८-अ *"
          },
          {
            "k": "फोटो",
            "l": "📷 पासपोर्ट फोटो *"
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
    "id": "mahasarathi",
    "cat": "card",
    "ic": "🏛️",
    "lbl": "Maha ID / महासारथी",
    "defMode": "no_pdf",
    "feeNote": "महासार्थी / MahaID नोंदणी, पिन रीसेट व स्मार्ट कार्ड",
    "docs": [
      "१२ अंकी आधार नंबर",
      "आधार लिंक मोबाईल (OTP)",
      "जन्मतारीख व पत्ता माहिती"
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
          "जन्मतारीख व पत्ता माहिती"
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
        "feeNote": "हरवलेले/खराब झालेले PAN कार्ड Reprint ऑर्डर सेवा",
        "docIdLbl": "PAN नंबर (माहित असल्यास) / पावती क्र.",
        "docIdPh": "उदा. ABCDE1234F (माहित नसल्यास आधार द्या)",
        "docs": [
          "PAN नंबर (किंवा आधारवरून शोध)",
          "आधार कार्ड व लिंक मोबाईल OTP",
          "पासपोर्ट फोटो व सही"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड (पुढची+मागची) *"
          },
          {
            "k": "जुनेPAN",
            "l": "💳 जुने PAN प्रत / पावती (असल्यास)"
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
        "feeNote": "PAN - आधार लिंक पडताळणी व ऑनलाईन अर्ज सेवा",
        "docIdLbl": "१० अंकी PAN नंबर *",
        "docIdPh": "उदा. ABCDE1234F",
        "docIdReq": true,
        "docs": [
          "PAN नंबर व प्रत",
          "आधार कार्ड (नाव व DOB जुळणारे)",
          "OTP साठी मोबाईल नंबर"
        ],
        "docSlots": [
          {
            "k": "PAN",
            "l": "💳 PAN कार्ड फोटो *"
          },
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड फोटो *"
          }
        ]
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
            "l": "📷 नवीन पासपोर्ट फोटो *"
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
          "आधार कार्ड व लिंक मोबाईल (OTP)",
          "नवीन पत्ता पुरावा (वीजबिल / रेशन / मतदान / डोमिसाईल इ.)"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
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
          "आधार कार्ड व लिंक मोबाईल OTP",
          "ओळख पुरावा (PAN / Voter ID / शाळा दाखला)",
          "पत्ता पुरावा (वीजबिल / रेशन / डोमिसाईल)"
        ],
        "docSlots": [
          {
            "k": "आधार",
            "l": "🪪 आधार कार्ड *"
          },
          {
            "k": "POI",
            "l": "💳 ओळख पुरावा (PAN / Voter ID) *"
          },
          {
            "k": "POA",
            "l": "🏠 पत्ता पुरावा (वीजबिल / रेशन / दाखला) *"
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
            "l": "💳 जुने PAN / आधार प्रत"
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
    "id": "ncl",
    "cat": "cert",
    "ic": "📑",
    "lbl": "नॉन-क्रिमिलेअर",
    "defMode": "no_pdf",
    "feeNote": "आपले सरकार पोर्टल उत्पन्न पडताळणी व अर्ज सेवा",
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
    "feeNote": "FSSAI नोंदणी फॉर्म व दस्तऐवज अपलोड सेवा",
    "docs": [
      "आधार कार्ड व PAN कार्ड",
      "पासपोर्ट साईज फोटो",
      "दुकानाचा पत्ता पुरावा (वीजबिल / भाडेकरार)",
      "खाद्य व्यवसाय प्रकार (किराणा/हॉटेल/डेअरी)"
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
    "rate": 500
  },
  {
    "id": "combo_farmer",
    "cat": "combo",
    "ic": "🌾",
    "lbl": "शेतकरी कॉम्बो पॅक",
    "defMode": "no_pdf",
    "feeNote": "Farmer ID + डिजिटल ७/१२ + PM-KISAN स्टेटस एकत्रित विशेष बचत पॅक",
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
  archivedOrders: []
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
      if (parsed.serviceOverrides && typeof parsed.serviceOverrides === "object") DB.serviceOverrides = parsed.serviceOverrides;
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
    console.error("DB load warn:", e.message);
  }
}

const cleanEnvUrl = (v) => String(v || "").replace(/^[\s'"]+|[,\s'"]+$/g, "").replace(/^(?:UPSTASH_REDIS_REST_URL|FIREBASE_DB_URL)=/i, "").replace(/[\s\u0000-\u001F\u007F'"]+/g, "").replace(/\/+$/, "");
const cleanEnvToken = (v) => String(v || "").replace(/^(?:UPSTASH_REDIS_REST_TOKEN|FIREBASE_DB_SECRET)=/i, "").replace(/^Bearer\s+/i, "").replace(/[\s\u0000-\u001F\u007F-\uFFFF'"]+/g, "");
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
      const u = new URL(urlStr);
      const lib = u.protocol === "http:" ? http : https;
      const buf = bodyStr != null ? Buffer.from(bodyStr, "utf8") : null;
      const req = lib.request({
        hostname: u.hostname,
        port: u.port || (u.protocol === "http:" ? 80 : 443),
        path: u.pathname + u.search,
        method,
        headers: { ...headers, ...(buf ? { "Content-Length": buf.length } : {}) },
        timeout: timeoutMs
      }, (r) => {
        const ch = [];
        r.on("data", (d) => ch.push(d));
        r.on("end", () => {
          try { resolve({ ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, text: Buffer.concat(ch).toString("utf8") }); }
          catch { resolve({ ok: false, status: r.statusCode, text: "", err: "read_err" }); }
        });
      });
      req.on("error", (e) => resolve({ ok: false, status: 0, text: "", err: String(e?.code || e?.message || "net_err").slice(0, 40) }));
      req.on("timeout", () => { try { req.destroy(); } catch {} resolve({ ok: false, status: 0, text: "", err: "timeout" }); });
      if (buf) req.write(buf);
      req.end();
    } catch (e) {
      resolve({ ok: false, status: 0, text: "", err: String(e?.code || e?.message || "url_err").slice(0, 40) });
    }
  });
}

async function cloudDbGetDetailed(key) {
  const kind = getCloudDbKind();
  if (kind === "upstash") {
    const r = await cloudJsonReq(`${UPSTASH_URL}/get/${encodeURIComponent(key)}`, "GET", { Authorization: `Bearer ${UPSTASH_TOKEN}` });
    if (!r.ok) return { ok: false, val: null, st: r.status, err: r.err || String(r.text || "").slice(0, 60) };
    try {
      const j = JSON.parse(r.text || "{}");
      if (typeof j.result === "string") return { ok: true, val: JSON.parse(j.result), st: r.status };
      return { ok: true, val: j.result || null, st: r.status };
    } catch (e) { return { ok: false, val: null, st: r.status, err: "parse:" + e.message }; }
  }
  if (kind === "firebase") {
    const q = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : "";
    const r = await cloudJsonReq(`${FIREBASE_URL}/${encodeURIComponent(key)}.json${q}`, "GET");
    if (!r.ok) return { ok: false, val: null, st: r.status, err: String(r.text || "").slice(0, 80) };
    try { return { ok: true, val: JSON.parse(r.text || "null"), st: r.status }; } catch (e) { return { ok: false, val: null, st: r.status, err: "parse:" + e.message }; }
  }
  return { ok: true, val: null, st: 200 };
}

async function cloudDbGet(key) {
  const r = await cloudDbGetDetailed(key);
  return r.ok ? r.val : null;
}

async function cloudDbSet(key, valObj) {
  const kind = getCloudDbKind();
  const str = JSON.stringify(valObj);
  if (kind === "upstash") {
    return cloudJsonReq(`${UPSTASH_URL}/set/${encodeURIComponent(key)}`, "POST", {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      "Content-Type": "text/plain; charset=utf-8"
    }, str, 7000);
  }
  if (kind === "firebase") {
    const q = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : "";
    return cloudJsonReq(`${FIREBASE_URL}/${encodeURIComponent(key)}.json${q}`, "PUT", {
      "Content-Type": "application/json; charset=utf-8"
    }, str, 7000);
  }
  return { ok: true };
}

let cloudHydratedOk = getCloudDbKind() === "local";
let ratesHydratedOk = getCloudDbKind() === "local";
let cloudHydrateRetryAt = 0;
let lastCloudDiag = {};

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
  }
}

async function hydrateCloudDb() {
  if (getCloudDbKind() === "local") {
    cloudHydratedOk = true;
    return true;
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const [rRes, mRes, oRes, vRes] = await Promise.all([
        cloudDbGetDetailed("parth_portal_rates_v1"),
        cloudDbGetDetailed("parth_portal_meta_v1"),
        cloudDbGetDetailed("parth_portal_orders_v1"),
        cloudDbGetDetailed("parth_portal_vault_v1")
      ]);
      lastCloudDiag = {
        rOk: rRes.ok, rSt: rRes.st || 0, rHas: !!(rRes.val && rRes.val.rates), rErr: rRes.err || "",
        mOk: mRes.ok, mSt: mRes.st || 0, mHas: !!(mRes.val && mRes.val.rates), mErr: mRes.err || ""
      };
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
      console.error("Cloud DB hydrate warn:", e.message);
    }
    if (attempt < 2) await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
  }
  return false;
}

async function ensureCloudHydrated() {
  await cloudHydratePromise;
  if (cloudHydratedOk || getCloudDbKind() === "local") return;
  const now = Date.now();
  if (now - cloudHydrateRetryAt < 4000) return;
  cloudHydrateRetryAt = now;
  await hydrateCloudDb();
}

function computeExpectedReadyStr(cardType, reqMode, isUrgent) {
  if (isUrgent) return "आज प्राधान्याने (Express ⚡)";
  const ct = String(cardType || "").toLowerCase();
  let days = reqMode === "pdf" ? 0 : 3;
  if (/satbara|aath_a|idautocut|a4combo|voterpvc|aadhaar|pan$/.test(ct)) days = 1;
  else if (/farmercard|newpan|eshram|abha|ayushman|npci/.test(ct)) days = 2;
  else if (/income|domicile|caste|ncl|rationcard|gazette|shopact/.test(ct)) days = 5;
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
    const entry = { id: "v_" + Date.now() + "_" + Math.floor(Math.random() * 999), label, name: rawName, mime: String(a.mime || "image/jpeg"), dataUrl: String(a.dataUrl), ts: Date.now() };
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

async function saveDb(opts = {}) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify({ meta: DB.meta, rates: DB.rates, customCards: DB.customCards, customSubOpts: DB.customSubOpts, hiddenIds: DB.hiddenIds, serviceOverrides: DB.serviceOverrides, agents: DB.agents, refCredits: DB.refCredits, loyaltyPoints: DB.loyaltyPoints, upiReceipts: DB.upiReceipts.slice(0, 80), vault: DB.vault, trackPins: DB.trackPins, couponUsage: DB.couponUsage, agentPayouts: DB.agentPayouts.slice(0, 200), leads: DB.leads.slice(0, 100), archivedOrders: DB.archivedOrders.slice(0, 150), orders: DB.orders.slice(0, 200), feedbacks: DB.feedbacks.slice(0, 100) }), "utf8");
  } catch (e) {
    console.error("DB save warn:", e.message);
  }
  if (getCloudDbKind() !== "local") {
    try {
      const hasRates = Object.keys(DB.rates).length > 0 || DB.customCards.length > 0 || Object.keys(DB.customSubOpts).length > 0 || DB.hiddenIds.length > 0 || Object.keys(DB.serviceOverrides).length > 0;
      const tasks = [];
      if (hasRates || opts.forceRates) {
        tasks.push(cloudDbSet("parth_portal_rates_v1", {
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
        }));
      }
      // Never overwrite cloud meta/orders if startup hydration failed (unless explicit sync-config)
      if (cloudHydratedOk || opts.forceMeta) {
        tasks.push(
          cloudDbSet("parth_portal_meta_v1", { meta: DB.meta, rates: DB.rates, customCards: DB.customCards, customSubOpts: DB.customSubOpts, hiddenIds: DB.hiddenIds, serviceOverrides: DB.serviceOverrides, agents: DB.agents, refCredits: DB.refCredits, loyaltyPoints: DB.loyaltyPoints, upiReceipts: DB.upiReceipts.slice(0, 80), trackPins: DB.trackPins, couponUsage: DB.couponUsage, agentPayouts: DB.agentPayouts.slice(0, 200), leads: DB.leads.slice(0, 100), feedbacks: DB.feedbacks.slice(0, 100) }),
          cloudDbSet("parth_portal_orders_v1", buildCompactOrdersForCloud()),
          cloudDbSet("parth_portal_vault_v1", buildCompactVaultForCloud())
        );
      }
      if (tasks.length) await Promise.all(tasks);
    } catch (e) {
      console.error("Cloud DB save warn:", e.message);
    }
  }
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
  return mergedBase.filter((c) => c && c.id && !hiddenSet.has(c.id)).map((c) => {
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
        ...(Array.isArray(sov.docs) ? { docs: sov.docs } : {}),
        ...(Array.isArray(sov.docSlots) ? { docSlots: sov.docSlots } : {}),
        ...(Array.isArray(sov.customFields) ? { customFields: sov.customFields } : {}),
        rate: resolveCardRate(DB.rates[`${c.id}__${s.sid}`], s.rate)
      };
    });
    return {
      ...c,
      ...(ov.lbl ? { lbl: ov.lbl } : {}),
      ...(ov.ic ? { ic: ov.ic } : {}),
      ...(ov.cat ? { cat: ov.cat } : {}),
      ...(ov.feeNote != null ? { feeNote: ov.feeNote } : {}),
      ...(ov.mode ? { defMode: ov.mode } : {}),
      ...(Array.isArray(ov.docs) ? { docs: ov.docs } : {}),
      ...(Array.isArray(ov.docSlots) ? { docSlots: ov.docSlots } : {}),
      ...(Array.isArray(ov.customFields) ? { customFields: ov.customFields } : {}),
      ...(typeof ov.popular === "boolean" ? { popular: ov.popular } : {}),
      rate: resolveCardRate(DB.rates[c.id], c.rate),
      subOpts: visSubs.length ? visSubs : undefined
    };
  });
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

const BAD_KEYS = new Set(["__proto__", "constructor", "prototype", "role", "isAdmin", "admin", "credits", "loyaltyPoints", "refCredits", "razorpayVerified", "upiAutoVerified"]);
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

const ALLOWED_UPLOAD_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "application/pdf"]);
const SAFE_DL_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "application/pdf"]);
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
function validateUploadDataUrl(dataUrl, declaredMime = "", maxBytes = MAX_UPLOAD_BYTES) {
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
  return { ok: true, mime, byteLen };
}

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, X-Shop-Pin"
  });
  res.end(body);
}

const PENDING_RZP_ORDERS = new Map();
const IDEMPOTENCY_KEYS = new Map();
function claimIdempotencyKey(raw) {
  const k = String(raw || "").trim().slice(0, 80);
  if (!k || k.length < 8) return { key: "", ok: true };
  const now = Date.now();
  if (IDEMPOTENCY_KEYS.size > 1000) {
    for (const [id, v] of IDEMPOTENCY_KEYS.entries()) {
      if (now - v.ts > 24 * 60 * 60 * 1000) IDEMPOTENCY_KEYS.delete(id);
    }
  }
  const existing = IDEMPOTENCY_KEYS.get(k);
  if (existing && now - existing.ts <= 24 * 60 * 60 * 1000) {
    return { key: k, ok: false, existing };
  }
  IDEMPOTENCY_KEYS.set(k, { state: "pending", ts: now, token: "" });
  return { key: k, ok: true };
}
function finishIdempotencyKey(key, ok, token = "") {
  if (!key) return;
  if (ok) IDEMPOTENCY_KEYS.set(key, { state: "done", ts: Date.now(), token });
  else IDEMPOTENCY_KEYS.delete(key);
}
const AUTH_FAIL_MAP = new Map();
function getClientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return fwd || String(req.socket?.remoteAddress || "unknown");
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
    const mins = Math.max(1, Math.ceil((row.resetAt - now) / 60000));
    return { ok: false, mins };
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
function requireShopPin(req, res) {
  const rlKey = `pin:${getClientIp(req)}`;
  const rl = checkAuthRateLimit(rlKey, 6);
  if (!rl.ok) {
    sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा चुकीचा PIN टाकला आहे. कृपया ${rl.mins} मिनिटांनी पुन्हा प्रयत्न करा.` });
    return false;
  }
  const given = String(req.headers["x-shop-pin"] || "");
  if (!given || !safeEqualStr(given, SHOP_PIN)) {
    recordAuthFail(rlKey);
    sendJson(res, 401, { ok: false, error: "अवैध Shop Sync PIN!" });
    return false;
  }
  clearAuthFail(rlKey);
  return true;
}

function readJsonBody(req, maxBytes = 22 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > maxBytes) {
        req.destroy();
        return reject(new Error("Payload too large"));
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
      catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
}

function getRzpCreds() {
  const id = String(DB.meta.razorpayKeyId || RZP_ID || "").trim();
  const secret = String(DB.meta.razorpayKeySecret || RZP_SECRET || "").trim();
  return { id, secret, enabled: !!(id && secret) };
}

function rzpRequest(method, apiPath, payloadObj) {
  return new Promise((resolve, reject) => {
    const rzp = getRzpCreds();
    const data = payloadObj ? JSON.stringify(payloadObj) : "";
    const auth = Buffer.from(`${rzp.id}:${rzp.secret}`).toString("base64");
    const req = https.request({
      hostname: "api.razorpay.com",
      path: apiPath,
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(data)
      }
    }, (r) => {
      const b = [];
      r.on("data", (d) => b.push(d));
      r.on("end", () => {
        try { resolve(JSON.parse(Buffer.concat(b).toString("utf8") || "{}")); }
        catch (e) { reject(e); }
      });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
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
  return new Promise((resolve) => {
    try {
      const req = https.request({ timeout: 10000, ...opts }, (r) => {
        const ch = [];
        r.on("data", (d) => ch.push(d));
        r.on("end", () => {
          const txt = Buffer.concat(ch).toString("utf8").replace(/\s+/g, " ").trim().slice(0, 140);
          const ok = r.statusCode >= 200 && r.statusCode < 300;
          resolve({ ok, detail: ok ? "OK" : `${label} HTTP ${r.statusCode}${txt ? ": " + txt : ""}` });
        });
      });
      req.on("error", (e) => resolve({ ok: false, detail: `${label}: ${e.message}` }));
      req.on("timeout", () => { try { req.destroy(); } catch {} resolve({ ok: false, detail: `${label}: timeout` }); });
      if (bodyBuf) req.write(bodyBuf);
      req.end();
    } catch (e) {
      resolve({ ok: false, detail: `${label}: ${e.message}` });
    }
  });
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
    if (!body.razorpayOrderId || !body.razorpayPaymentId || !body.razorpaySignature) {
      return { ok: false, status: 403, error: "⚠️ Razorpay पेमेंट पूर्ण झालेले नाही!" };
    }
    const rzpPayId = String(body.razorpayPaymentId || "").trim();
    if (ORDERS.some((o) => o && o.status !== "Rejected" && o.razorpayPaymentId === rzpPayId)) {
      return { ok: false, status: 400, error: "⚠️ हा Razorpay Payment ID आधीच वापरला गेला आहे!" };
    }
    const expected = crypto.createHmac("sha256", rzp.secret)
      .update(`${body.razorpayOrderId}|${rzpPayId}`)
      .digest("hex");
    if (!expected || !body.razorpaySignature || !safeEqualStr(expected, body.razorpaySignature)) {
      return { ok: false, status: 403, error: "Invalid Razorpay payment signature" };
    }
    let rzpVerifiedViaApi = false;
    try {
      const p = await rzpRequest("GET", `/v1/payments/${encodeURIComponent(rzpPayId)}`);
      if (p && p.id) {
        if (p.order_id && p.order_id !== body.razorpayOrderId) {
          return { ok: false, status: 403, error: "⚠️ Razorpay Order ID जुळत नाही!" };
        }
        if (p.status !== "captured" && p.status !== "authorized") {
          return { ok: false, status: 403, error: `⚠️ Razorpay पेमेंट पूर्ण झालेले नाही (${p.status})!` };
        }
        if (Number(p.amount || 0) < Math.round(effRate * 100)) {
          return { ok: false, status: 403, error: `⚠️ पेमेंट रक्कम कमी आहे! कृपया ₹${effRate} पूर्ण भरा.` };
        }
        rzpVerifiedViaApi = true;
      }
    } catch {}
    if (!rzpVerifiedViaApi) {
      const rec = PENDING_RZP_ORDERS.get(String(body.razorpayOrderId || ""));
      if (!rec || Number(rec.amount || 0) < Number(effRate || 0)) {
        return { ok: false, status: 403, error: "⚠️ पेमेंट रक्कम पडताळणी होऊ शकली नाही. कृपया पुन्हा प्रयत्न करा." };
      }
    }
    return {
      ok: true, razorpayVerified: true, upiAutoVerified: false, upiMismatchWarning: false,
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

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, X-Shop-Pin", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" });
    return res.end();
  }

  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);

    await ensureCloudHydrated();
    if (req.method === "GET" && (u.pathname === "/health" || u.pathname === "/api/health")) {
      return sendJson(res, 200, {
        ok: true,
        service: "parth-online-seva-portal",
        orders: ORDERS.length,
        ratesCount: Object.keys(DB.rates).length,
        ratesUpdatedAt: Number(DB.meta.ratesUpdatedAt) || 0,
        customCards: (DB.customCards || []).length,
        cloudDb: getCloudDbKind(),
        cloudHydrated: cloudHydratedOk,
        ratesHydrated: ratesHydratedOk,
        cloudDiag: lastCloudDiag
      });
    }

    if (req.method === "GET" && (u.pathname === "/" || u.pathname === "/index.html" || u.pathname === "/track")) {
      const html = fs.readFileSync(path.join(__dirname, "public", "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": html.length, "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN", "Referrer-Policy": "strict-origin-when-cross-origin" });
      return res.end(html);
    }

    if (req.method === "GET" && u.pathname === "/portal_addons.js") {
      const js = fs.readFileSync(path.join(__dirname, "public", "portal_addons.js"));
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=300, must-revalidate", "Content-Length": js.length });
      return res.end(js);
    }

    if (req.method === "GET" && u.pathname === "/portal_v61_suite.js") {
      const p61 = path.join(__dirname, "public", "portal_v61_suite.js");
      const js = fs.existsSync(p61) ? fs.readFileSync(p61) : Buffer.from("");
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=300, must-revalidate", "Content-Length": js.length });
      return res.end(js);
    }

    if (req.method === "GET" && u.pathname === "/portal_scanner.js") {
      const ps = path.join(__dirname, "public", "portal_scanner.js");
      const js = fs.existsSync(ps) ? fs.readFileSync(ps) : Buffer.from("");
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=300, must-revalidate", "Content-Length": js.length });
      return res.end(js);
    }

    if (req.method === "GET" && u.pathname === "/portal_scanseprint.js") {
      const psp = path.join(__dirname, "public", "portal_scanseprint.js");
      const js = fs.existsSync(psp) ? fs.readFileSync(psp) : Buffer.from("");
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=300, must-revalidate", "Content-Length": js.length });
      return res.end(js);
    }

    if (req.method === "GET" && u.pathname === "/portal_motion.js") {
      const pmj = path.join(__dirname, "public", "portal_motion.js");
      const js = fs.existsSync(pmj) ? fs.readFileSync(pmj) : Buffer.from("");
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=300, must-revalidate", "X-Content-Type-Options": "nosniff", "Content-Length": js.length });
      return res.end(js);
    }

    if (req.method === "GET" && u.pathname === "/portal_motion.css") {
      const pmc = path.join(__dirname, "public", "portal_motion.css");
      const css = fs.existsSync(pmc) ? fs.readFileSync(pmc) : Buffer.from("");
      res.writeHead(200, { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=300, must-revalidate", "X-Content-Type-Options": "nosniff", "Content-Length": css.length });
      return res.end(css);
    }

    if (req.method === "GET" && (u.pathname === "/pdfjs/pdf.min.mjs" || u.pathname === "/pdfjs/pdf.worker.min.mjs")) {
      const fn = u.pathname.endsWith("worker.min.mjs") ? "pdf.worker.min.mjs" : "pdf.min.mjs";
      const fp = path.join(__dirname, "public", "pdfjs", fn);
      if (!fs.existsSync(fp)) return sendJson(res, 404, { ok: false, error: "PDF module not found" });
      const buf = fs.readFileSync(fp);
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=86400", "Content-Length": buf.length });
      return res.end(buf);
    }

    if (req.method === "GET" && u.pathname === "/portal_v63_orders.js") {
      const p63 = path.join(__dirname, "public", "portal_v63_orders.js");
      const js = fs.existsSync(p63) ? fs.readFileSync(p63) : Buffer.from("");
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Content-Length": js.length });
      return res.end(js);
    }

    if (req.method === "GET" && u.pathname === "/jsQR.min.js") {
      const pj = path.join(__dirname, "public", "jsQR.min.js");
      const js = fs.existsSync(pj) ? fs.readFileSync(pj) : Buffer.from("");
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=86400", "Content-Length": js.length });
      return res.end(js);
    }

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

    if (req.method === "GET" && u.pathname === "/manifest.json") {
      const mf = fs.readFileSync(path.join(__dirname, "public", "manifest.json"));
      res.writeHead(200, { "Content-Type": "application/manifest+json; charset=utf-8", "Content-Length": mf.length });
      return res.end(mf);
    }

    if (req.method === "GET" && u.pathname === "/sw.js") {
      const sw = fs.readFileSync(path.join(__dirname, "public", "sw.js"));
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Content-Length": sw.length });
      return res.end(sw);
    }

    if (req.method === "GET" && u.pathname === "/icon.svg") {
      const ic = fs.readFileSync(path.join(__dirname, "public", "icon.svg"));
      res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8", "Content-Length": ic.length });
      return res.end(ic);
    }

    if (req.method === "GET" && u.pathname === "/og-banner.png") {
      const p = path.join(__dirname, "public", "og-banner.png");
      if (!fs.existsSync(p)) return sendJson(res, 404, { ok: false });
      const png = fs.readFileSync(p);
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400", "Content-Length": png.length });
      return res.end(png);
    }

    if (req.method === "GET" && (u.pathname === "/agent" || u.pathname === "/agent.html")) {
      const aPath = path.join(__dirname, "public", "agent.html");
      if (!fs.existsSync(aPath)) return sendJson(res, 404, { ok: false, error: "agent.html missing" });
      const html = fs.readFileSync(aPath);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": html.length });
      return res.end(html);
    }

    if (req.method === "GET" && (u.pathname === "/display" || u.pathname === "/display.html")) {
      const dPath = path.join(__dirname, "public", "display.html");
      if (!fs.existsSync(dPath)) return sendJson(res, 404, { ok: false, error: "display.html missing" });
      const html = fs.readFileSync(dPath);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": html.length });
      return res.end(html);
    }

    if (req.method === "GET" && u.pathname === "/api/display") {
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
      return sendJson(res, 200, {
        ok: true,
        shop: DB.meta.shop || SHOP_NAME,
        banner: DB.meta.banner || SHOP_BANNER,
        phone: DB.meta.phone || SHOP_PHONE,
        nowServing,
        readyTokens,
        promoRates: getEffectiveCards().slice(0, 12).map((c) => ({ lbl: c.lbl, rate: c.rate, ic: c.ic || "📄" })),
        ts: Date.now()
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
        `URL:${getPortalBaseUrl(req) || "https://parth-online-seva-portal.onrender.com"}`,
        "END:VCARD"
      ].filter(Boolean).join("\r\n");
      res.writeHead(200, { "Content-Type": "text/vcard; charset=utf-8", "Content-Disposition": 'attachment; filename="ParthOnlineSeva.vcf"' });
      return res.end(vcf);
    }

    if (req.method === "GET" && (u.pathname === "/card" || u.pathname === "/card.html")) {
      const sh = escHtml(DB.meta.shop || SHOP_NAME), ph = String(DB.meta.phone || SHOP_PHONE).replace(/\D/g, "").slice(-10), addr = escHtml(DB.meta.address || SHOP_ADDR), upi = escHtml(DB.meta.upi || SHOP_UPI), mp = safeHttpUrl(DB.meta.mapUrl || SHOP_MAP_URL);
      const topCards = getEffectiveCards().slice(0, 14).map((c) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed #E2E8F0;font-size:13px;"><span>${escHtml(c.ic || "📄")} ${escHtml(c.lbl)}</span><b style="color:#15803D;">₹${escHtml(c.rate)}</b></div>`).join("");
      const ogImg = escHtml(`${getPortalBaseUrl(req) || "https://parth-online-seva-portal.onrender.com"}/og-banner.png`);
      const html = `<!doctype html><html lang="mr"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${sh} • Digital Card</title><meta property="og:type" content="website"/><meta property="og:title" content="${sh} • डिजिटल व्हिजिटिंग कार्ड व सेवा दरपत्रक"/><meta property="og:description" content="सर्व शासकीय सेवा, दाखले, ७/१२, PAN व स्मार्ट कार्ड — घरबसल्या अर्ज करा!"/><meta property="og:image" content="${ogImg}"/><style>body{font-family:system-ui,-apple-system,sans-serif;background:#F1F5F9;margin:0;padding:16px;color:#0F172A}.card{max-width:440px;margin:0 auto;background:#FFF;border-radius:18px;overflow:hidden;box-shadow:0 12px 30px rgba(15,23,42,.12);border:1px solid #CBD5E1}.hdr{background:linear-gradient(135deg,#0b2543,#174a78);color:#FFF;padding:20px;text-align:center;border-bottom:4px solid #ff6a00}.btn{display:block;text-align:center;padding:11px;border-radius:10px;font-weight:900;text-decoration:none;margin-top:8px;font-size:14px}</style></head><body><div class="card"><div class="hdr"><div style="font-size:21px;font-weight:900;">🏛️ ${sh}</div><div style="font-size:12px;opacity:.9;margin-top:4px;">महा-ई-सेवा केंद्र • CSC • ऑनलाइन अर्ज व प्रिंट</div>${addr ? `<div style="font-size:12px;margin-top:5px;color:#FDE68A;">📍 ${addr}</div>` : ""}</div><div style="padding:16px;"><a class="btn" style="background:#15803D;color:#FFF;" href="/">🌐 घरबसल्या ऑनलाईन अर्ज करा →</a><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;"><a class="btn" style="background:#1D4ED8;color:#FFF;" href="/api/shop.vcf">📇 नंबर सेव्ह (.vcf)</a><a class="btn" style="background:#DCFCE7;color:#15803D;" href="https://wa.me/91${ph}">💬 WhatsApp</a></div>${mp ? `<a class="btn" style="background:#FEF3C7;color:#92400E;" target="_blank" rel="noopener noreferrer" href="${escHtml(mp)}">🗺️ दुकानाचा रस्ता (Google Map)</a>` : ""}${upi ? `<div style="margin-top:10px;text-align:center;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;padding:8px;font-size:12.5px;font-weight:800;">💳 पेमेंट UPI: <b style="color:#1D4ED8;">${upi}</b></div>` : ""}<div style="margin-top:14px;font-weight:900;font-size:14px;color:#0b2543;">📋 प्रमुख सेवा व दर:</div>${topCards}</div></div></body></html>`;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": Buffer.byteLength(html), "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN" });
      return res.end(html);
    }

    if (req.method === "GET" && (u.pathname === "/admin" || u.pathname === "/admin.html")) {
      const adminPath = path.join(__dirname, "public", "admin.html");
      if (!fs.existsSync(adminPath)) return sendJson(res, 404, { ok: false, error: "admin.html missing" });
      const html = fs.readFileSync(adminPath);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": html.length, "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN", "Referrer-Policy": "strict-origin-when-cross-origin" });
      return res.end(html);
    }

    if (req.method === "GET" && u.pathname === "/mh-geo.json") {
      const geo = fs.readFileSync(path.join(__dirname, "public", "mh_geo.json"));
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Length": geo.length });
      return res.end(geo);
    }

    if (req.method === "GET" && u.pathname === "/mh-villages.json") {
      const vgz = fs.readFileSync(path.join(__dirname, "public", "mh_villages.json.gz"));
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Encoding": "gzip", "Cache-Control": "public, max-age=86400", "Content-Length": vgz.length });
      return res.end(vgz);
    }

    if (req.method === "GET" && u.pathname === "/api/config") {
      const rzp = getRzpCreds();
      const fbList = Array.isArray(FEEDBACKS) ? FEEDBACKS : [];
      const ratingCount = fbList.length;
      const ratingAvg = ratingCount
        ? Number((fbList.reduce((s, f) => s + (Number(f.stars) || 5), 0) / ratingCount).toFixed(1))
        : null;
      const recentReviews = fbList.filter((f) => Number(f.stars) >= 4 && f.comment).slice(0, 6);
      return sendJson(res, 200, {
        ok: true,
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
      });
    }

    if (req.method === "POST" && u.pathname === "/api/feedback") {
      const body = await readJsonBody(req, 32 * 1024);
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
      let okAgent = false;
      if (agCodeArg && agPinArg) {
        const agRlKey = `agresub:${getClientIp(req)}:${agCodeArg}`;
        const agRl = checkAuthRateLimit(agRlKey, 8);
        if (!agRl.ok) return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा चुकीचा एजंट PIN! ${agRl.mins} मिनिटांनी प्रयत्न करा.` });
        const agObj = Array.isArray(DB.agents) ? DB.agents.find((a) => String(a.code || "").toUpperCase() === agCodeArg) : null;
        if (agObj && safeEqualStr(String(agObj.pin || ""), agPinArg) && String(ord.agentCode || "").toUpperCase() === agCodeArg) {
          okAgent = true;
          clearAuthFail(agRlKey);
        } else {
          recordAuthFail(agRlKey);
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
          if (!pinRl.ok) return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा चुकीचा Track PIN! ${pinRl.mins} मिनिटांनी प्रयत्न करा.` });
          if (!safeEqualStr(savedPin, String(body.pin || "").trim())) {
            recordAuthFail(pinRlKey);
            return sendJson(res, 403, { ok: false, error: "Track PIN आवश्यक आहे." });
          }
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
          return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा चुकीचा Track PIN! कृपया ${rl.mins} मिनिटांनी प्रयत्न करा.` });
        }
        if (!pinParam || !safeEqualStr(savedPin, pinParam)) {
          if (pinParam) recordAuthFail(trkRlKey);
          return sendJson(res, 200, {
            ok: true,
            pinRequired: true,
            wrongPin: !!pinParam,
            mobileMasked: mobForLoy.replace(/(\d{2})\d{5}(\d{3})/, "$1*****$2"),
            orders: []
          });
        }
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
        readyFileName: o.readyFile?.name || ""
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
      if (!setPinRl.ok) return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा चुकीचा PIN प्रयत्न! कृपया ${setPinRl.mins} मिनिटांनी प्रयत्न करा.` });
      const hasOrd = ORDERS.some((o) => String(o.mobile || "").endsWith(mob) && (!verifyTok || String(o.token || "").toUpperCase() === verifyTok));
      if (!hasOrd) {
        recordAuthFail(setPinRlKey);
        return sendJson(res, 403, { ok: false, error: "अर्ज पडताळणी जुळली नाही." });
      }
      if (curPin && !safeEqualStr(curPin, oldPin)) {
        recordAuthFail(setPinRlKey);
        return sendJson(res, 403, { ok: false, error: "सध्याचा PIN चुकीचा आहे." });
      }
      clearAuthFail(setPinRlKey);
      if (!newPin) delete DB.trackPins[mob];
      else if (newPin.length !== 4) return sendJson(res, 400, { ok: false, error: "कृपया नेमका ४ अंकी PIN टाका." });
      else DB.trackPins[mob] = newPin;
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
      if (!otpRl.ok) return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा OTP प्रयत्न! कृपया ${otpRl.mins} मिनिटांनी प्रयत्न करा.` });
      if (savedPin && !safeEqualStr(savedPin, String(body.pin || "").trim())) {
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
      if (!otpRl.ok) return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा OTP प्रयत्न! कृपया ${otpRl.mins} मिनिटांनी प्रयत्न करा.` });
      if (savedPin && !safeEqualStr(savedPin, String(body.pin || "").trim())) {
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
      if (!otpRl.ok) return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा OTP प्रयत्न! कृपया ${otpRl.mins} मिनिटांनी प्रयत्न करा.` });
      if (savedPin && !safeEqualStr(savedPin, String(body.pin || "").trim())) {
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
        return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा चुकीचा प्रयत्न! कृपया ${rl.mins} मिनिटांनी प्रयत्न करा.` });
      }
      const allPool = [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])];
      const tokMatchesMob = !!(tokParam && allPool.some((o) => String(o.mobile || "").endsWith(mob) && String(o.token || "").toUpperCase() === tokParam));
      const pinOk = !!(curPin && pinParam && safeEqualStr(curPin, pinParam));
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
      clearAuthFail(vltRlKey);
      return sendJson(res, 200, { ok: true, pinRequired: false, tokenRequired: false, docs: list });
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

    if (req.method === "GET" && u.pathname === "/api/order-result") {
      const id = String(u.searchParams.get("id") || "");
      const kind = String(u.searchParams.get("kind") || "ready");
      const q = String(u.searchParams.get("q") || "").trim().toUpperCase().replace(/^#/, "");
      const pinParam = String(u.searchParams.get("pin") || "").trim();
      const digits = q.replace(/\D/g, "").slice(-10);
      const allO = [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])];
      const ord = allO.find((o) => o.id === id);
      const targetFile = kind === "proof" ? ord?.submissionProof : (kind === "challan" ? ord?.govtChallan : ord?.readyFile);
      if (!ord || !targetFile || !targetFile.dataUrl) {
        return sendJson(res, 404, { ok: false, error: "तयार फाईल अद्याप उपलब्ध नाही." });
      }
      if (kind === "ready" && Number(ord.dueAmt) > 0) {
        return sendJson(res, 402, { ok: false, dueAmt: Number(ord.dueAmt), error: `⚠️ PDF डाउनलोड करण्यासाठी बाकी रक्कम ₹${Number(ord.dueAmt)} भरा.` });
      }
      const m10 = String(ord.mobile || "").replace(/\D/g, "").slice(-10);
      const savedPin = (m10.length === 10 && DB.trackPins) ? String(DB.trackPins[m10] || "") : "";
      const dlRlKey = `dl:${getClientIp(req)}:${m10 || ord.id}`;
      if (savedPin) {
        const rl = checkAuthRateLimit(dlRlKey, 8);
        if (!rl.ok) return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा चुकीचा Track PIN! कृपया ${rl.mins} मिनिटांनी प्रयत्न करा.` });
      }
      const okAuth = (q && String(ord.token || "").toUpperCase() === q) || (digits.length === 10 && String(ord.mobile || "").endsWith(digits));
      if (!okAuth || (savedPin && !safeEqualStr(savedPin, pinParam))) {
        if (savedPin && pinParam) recordAuthFail(dlRlKey);
        return sendJson(res, 403, { ok: false, error: "डाउनलोड पडताळणी जुळली नाही." });
      }
      if (savedPin) clearAuthFail(dlRlKey);
      const b64Part = String(targetFile.dataUrl).split(",")[1] || "";
      const buf = Buffer.from(b64Part, "base64");
      const safeName = sanitizeDlFilename(ord, targetFile.name, targetFile.mime);
      const rawMime = String(targetFile.mime || "").toLowerCase().trim();
      const safeMime = SAFE_DL_MIMES.has(rawMime) ? rawMime : "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": safeMime,
        "Content-Disposition": `attachment; filename="${safeName}"`,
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
      const payCheck = await verifyIncomingOrderPayment(body, amt, getRzpCreds());
      if (!payCheck.ok) return sendJson(res, payCheck.status || 400, { ok: false, error: payCheck.error });
      if (payCheck.matchedRx) payCheck.matchedRx.usedByOrder = `${ord.token}_DUE`;
      ord.dueAmt = 0;
      if (payCheck.utrClean) ord.dueUtr = payCheck.utrClean;
      ord.statusNote = `✅ बाकी रक्कम ₹${amt} जमा — PDF डाउनलोड अनलॉक!`;
      appendAudit(ord, "Customer", `बाकी रक्कम ₹${amt} भरली (${payCheck.payMethod})`);
      await saveDb();
      notifyOwnerText(`Due Cleared #${ord.token}`, `🔓 बाकी रक्कम ₹${amt} जमा! #${ord.token} PDF अनलॉक झाले.`).catch(() => {});
      return sendJson(res, 200, { ok: true, cleared: amt });
    }

    if (req.method === "POST" && u.pathname === "/api/create-razorpay-order") {
      const body = await readJsonBody(req, 64 * 1024);
      const cardsNow = getEffectiveCards();
      let amt = 0;
      if (body.dueOrderId) {
        const eo = ORDERS.find((x) => x.id === body.dueOrderId && Number(x.dueAmt) > 0);
        if (!eo) return sendJson(res, 404, { ok: false, error: "बाकी रक्कम सापडली नाही" });
        amt = Number(eo.dueAmt);
      } else if (body.extraOrderId) {
        const eo = ORDERS.find((x) => x.id === body.extraOrderId && Number(x.extraFeeReq) > 0);
        if (!eo) return sendJson(res, 404, { ok: false, error: "अतिरिक्त फी रिक्वेस्ट सापडली नाही" });
        amt = Number(eo.extraFeeReq);
      } else if (Array.isArray(body.cartItems) && body.cartItems.length) {
        let baseTot = 0;
        for (const ci of body.cartItems.slice(0, 12)) {
          const c = cardsNow.find((x) => x.id === ci.cardType);
          if (!c) return sendJson(res, 400, { ok: false, error: "अवैध सेवा निवडली आहे." });
          const s = Array.isArray(c.subOpts) && ci.subOptId ? c.subOpts.find((x) => x.sid === ci.subOptId) : null;
          baseTot += Number((s && s.rate != null) ? s.rate : c.rate) || 0;
        }
        amt = computeOrderRateWithCoupon(cardsNow[0], null, body.couponCode, body.buyerMobile || "", baseTot).finalRate;
      } else if (body.cardType === "scan_print") {
        const spChk = validateScanPrintSpec(body.details?.printSpec);
        if (!spChk.ok) return sendJson(res, 400, { ok: false, error: spChk.error });
        amt = spChk.rate;
      } else {
        const card = cardsNow.find((c) => c.id === body.cardType);
        if (!card) return sendJson(res, 400, { ok: false, error: "अवैध सेवा निवडली आहे." });
        const sub = Array.isArray(card.subOpts) && body.subOptId ? card.subOpts.find((s) => s.sid === body.subOptId) : null;
        amt = computeOrderRateWithCoupon(card, sub, body.couponCode, body.buyerMobile || "", null, !!body.useLoyalty).finalRate;
        if (body.isUrgent) amt += (Number(DB.meta.expressFee) || 20);
        if (body.advanceMode && amt >= 150) amt = Math.ceil(amt / 2);
      }
      const rzp = getRzpCreds();
      if (!rzp.enabled) return sendJson(res, 200, { ok: true, manualMode: true, amount: amt });
      const rzpOrder = await rzpRequest("POST", "/v1/orders", {
        amount: amt * 100,
        currency: "INR",
        receipt: `pos_${Date.now()}`
      });
      if (rzpOrder && rzpOrder.id) {
        if (PENDING_RZP_ORDERS.size > 400) {
          const cutoff = Date.now() - 2 * 60 * 60 * 1000;
          for (const [k, v] of PENDING_RZP_ORDERS.entries()) {
            if (v.ts < cutoff) PENDING_RZP_ORDERS.delete(k);
          }
        }
        PENDING_RZP_ORDERS.set(String(rzpOrder.id), { amount: amt, ts: Date.now() });
      }
      return sendJson(res, 200, {
        ok: !!rzpOrder.id,
        orderId: rzpOrder.id,
        amount: rzpOrder.amount,
        keyId: rzp.id,
        error: rzpOrder.error?.description || ""
      });
    }

    if (req.method === "POST" && u.pathname === "/api/submit-order") {
      const body = await readJsonBody(req);
      const idem = claimIdempotencyKey(body.clientOrderId);
      if (!idem.ok) {
        const tokTxt = idem.existing?.token ? ` (#${idem.existing.token})` : "";
        return sendJson(res, 409, { ok: false, duplicate: true, token: idem.existing?.token || "", error: `ही ऑर्डर आधीच नोंदवली गेली आहे${tokTxt}.` });
      }
      const sendErr = (st, obj) => { finishIdempotencyKey(idem.key, false); return sendJson(res, st, obj); };
      try {
      const isScanPrint = body.cardType === "scan_print";
      const cardsNow = getEffectiveCards();
      const card = isScanPrint
        ? { id: "scan_print", lbl: "🖨️ झटपट प्रिंट / झेरॉक्स", rate: Number(DB.meta.printBwRate) || 2 }
        : cardsNow.find((c) => c.id === body.cardType);
      if (!card) return sendErr(400, { ok: false, error: "अवैध सेवा निवडली आहे." });
      const sub = !isScanPrint && Array.isArray(card.subOpts) && body.subOptId ? card.subOpts.find((s) => s.sid === body.subOptId) : null;
      let effRate = 0, baseRate = 0, discount = 0, couponCode = "", calcRefMob = "", calcLoyaltyUsed = 0;
      if (isScanPrint) {
        const spChk = validateScanPrintSpec(body.details?.printSpec);
        if (!spChk.ok) return sendErr(400, { ok: false, error: spChk.error });
        effRate = spChk.rate;
        baseRate = effRate;
      } else {
        const calc = computeOrderRateWithCoupon(card, sub, body.couponCode, body.mobile || "", null, !!body.useLoyalty);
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
      const mode = body.requestMode === "no_pdf" ? "no_pdf" : "pdf";
      const rawAtts = Array.isArray(body.attachments) ? body.attachments.slice(0, isScanPrint ? 10 : 8) : [];
      const atts = [];
      for (const a of rawAtts) {
        if (!a || !a.dataUrl) continue;
        const fv = validateUploadDataUrl(a.dataUrl, a.mime || "");
        if (!fv.ok) return sendJson(res, 400, { ok: false, error: fv.error });
        atts.push({ ...a, mime: fv.mime, name: String(a.name || "doc").slice(0, 80) });
      }
      if (body.dataUrl) {
        const dv = validateUploadDataUrl(body.dataUrl, body.mime || "");
        if (!dv.ok) return sendJson(res, 400, { ok: false, error: dv.error });
      }
      const firstDataUrl = body.dataUrl || (atts[0]?.dataUrl || "");
      const rzp = getRzpCreds();
      if (!body.customerName || mob.length !== 10 || (mode === "pdf" && !firstDataUrl)) {
        return sendJson(res, 400, { ok: false, error: "नाव, १० अंकी WhatsApp क्र. व PDF/तपशील आवश्यक आहे." });
      }
      const payCheck = (isScanPrint && body.payMethod === "cash_counter")
        ? { ok: true, razorpayVerified: false, upiAutoVerified: false, upiMismatchWarning: false, payMethod: "CounterCash", payProofUrl: "", payProofHash: "", utrClean: "", rzpPayId: "", matchedRx: null }
        : await verifyIncomingOrderPayment(body, payAmtNow, rzp);
      if (!payCheck.ok) {
        return sendJson(res, payCheck.status || 400, { ok: false, error: payCheck.error });
      }
      const agCode = String(body.agentCode || "").trim().toUpperCase();
      const agObj = agCode && Array.isArray(DB.agents) ? DB.agents.find((a) => String(a.code || "").toUpperCase() === agCode) : null;
      const agentComm = agObj ? Math.round(effRate * ((Number(agObj.commissionPct) || 10) / 100)) : 0;
      const token = genWebToken();
      if (payCheck.matchedRx) payCheck.matchedRx.usedByOrder = token;
      const order = {
        id: "web_" + Date.now(),
        token,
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
      await saveDb();
      finishIdempotencyKey(idem.key, true, token);
      notifyOwnerWhatsApp(order).catch(() => {});
      const base = getPortalBaseUrl(req);
      const trackUrl = base ? `${base}/track?q=${encodeURIComponent(token)}` : `/track?q=${encodeURIComponent(token)}`;
      sendCustomerWa(mob, `नमस्कार ${order.customerName}, *${DB.meta.shop || SHOP_NAME}* कडे तुमचा *${order.cardLabel}* अर्ज (#${token}, ₹${order.rate}) नोंदवला गेला आहे ✅.\n🔍 थेट स्टेटस व PDF डाउनलोड लिंक:\n${trackUrl}`).catch(() => {});
      return sendJson(res, 200, { ok: true, token, id: order.id });
      } catch (innerErr) {
        finishIdempotencyKey(idem.key, false);
        throw innerErr;
      }
    }

    if (req.method === "POST" && u.pathname === "/api/submit-cart") {
      const body = await readJsonBody(req);
      const idem = claimIdempotencyKey(body.clientOrderId);
      if (!idem.ok) {
        const tokTxt = idem.existing?.token ? ` (#${idem.existing.token})` : "";
        return sendJson(res, 409, { ok: false, duplicate: true, token: idem.existing?.token || "", error: `ही कार्ट ऑर्डर आधीच नोंदवली गेली आहे${tokTxt}.` });
      }
      const sendCartErr = (st, obj) => { finishIdempotencyKey(idem.key, false); return sendJson(res, st, obj); };
      try {
      const items = Array.isArray(body.items) ? body.items.slice(0, 12) : [];
      if (!items.length) return sendCartErr(400, { ok: false, error: "कार्ट रिकामा आहे." });
      const cardsNow = getEffectiveCards();
      let baseTot = 0;
      for (const it of items) {
        const c = cardsNow.find((x) => x.id === it.cardType);
        if (!c) return sendJson(res, 400, { ok: false, error: "कार्टमध्ये अवैध सेवा आहे." });
        const sb = Array.isArray(c.subOpts) && it.subOptId ? c.subOpts.find((x) => x.sid === it.subOptId) : null;
        baseTot += Number((sb && sb.rate != null) ? sb.rate : c.rate) || 0;
        if (it.dataUrl) {
          const dv = validateUploadDataUrl(it.dataUrl, it.mime || "");
          if (!dv.ok) return sendJson(res, 400, { ok: false, error: dv.error });
        }
        if (Array.isArray(it.attachments)) {
          for (const a of it.attachments.slice(0, 8)) {
            if (!a || !a.dataUrl) continue;
            const fv = validateUploadDataUrl(a.dataUrl, a.mime || "");
            if (!fv.ok) return sendJson(res, 400, { ok: false, error: fv.error });
          }
        }
      }
      const calc = computeOrderRateWithCoupon(cardsNow[0], null, body.couponCode, items[0]?.mobile || "", baseTot);
      const rzp = getRzpCreds();
      const payCheck = await verifyIncomingOrderPayment(body, calc.finalRate, rzp);
      if (!payCheck.ok) {
        return sendJson(res, payCheck.status || 400, { ok: false, error: payCheck.error });
      }
      const agCode = String(body.agentCode || "").trim().toUpperCase();
      const agObj = agCode && Array.isArray(DB.agents) ? DB.agents.find((a) => String(a.code || "").toUpperCase() === agCode) : null;
      const cartGroupId = "CART-" + Date.now();
      const tokens = [];
      items.forEach((it, idx) => {
        const c = cardsNow.find((x) => x.id === it.cardType) || cardsNow[0];
        const sb = Array.isArray(c.subOpts) && it.subOptId ? c.subOpts.find((x) => x.sid === it.subOptId) : null;
        const itemRate = Number((sb && sb.rate != null) ? sb.rate : c.rate) || 50;
        const mob = String(it.mobile || "").replace(/\D/g, "").slice(-10);
        const token = genWebToken();
        tokens.push(token);
        if (idx === 0 && payCheck.matchedRx) payCheck.matchedRx.usedByOrder = token;
        const atts = Array.isArray(it.attachments) ? it.attachments.slice(0, 8) : [];
        const effRate = idx === 0 ? Math.max(1, itemRate - calc.discount) : itemRate;
        const agentComm = agObj ? Math.round(effRate * ((Number(agObj.commissionPct) || 10) / 100)) : 0;
        ORDERS.unshift({
          id: "web_" + Date.now() + "_" + idx,
          token,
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
      await saveDb();
      finishIdempotencyKey(idem.key, true, tokens[0] || "");
      notifyOwnerText(`Cart Order ${tokens.join(", ")}`, `🛒 नवीन कार्ट ऑर्डर (${tokens.length} सेवा, ₹${calc.finalRate})!\nटोकन: ${tokens.join(", ")}\nग्राहक: ${items[0]?.customerName} (${items[0]?.mobile})`).catch(() => {});
      return sendJson(res, 200, { ok: true, tokens, token: tokens[0], cartGroupId });
      } catch (innerErr) {
        finishIdempotencyKey(idem.key, false);
        throw innerErr;
      }
    }

    if (req.method === "POST" && u.pathname === "/api/agent/login") {
      const body = await readJsonBody(req, 16 * 1024);
      const code = String(body.code || "").trim().toUpperCase();
      const pin = String(body.pin || "").trim();
      const agRlKey = `ag:${getClientIp(req)}:${code}`;
      const rl = checkAuthRateLimit(agRlKey, 6);
      if (!rl.ok) return sendJson(res, 429, { ok: false, error: `⏳ खूप वेळा चुकीचा एजंट PIN! कृपया ${rl.mins} मिनिटांनी प्रयत्न करा.` });
      const ag = (Array.isArray(DB.agents) ? DB.agents : []).find((a) => String(a.code || "").toUpperCase() === code && safeEqualStr(String(a.pin || ""), pin));
      if (!ag) {
        recordAuthFail(agRlKey);
        return sendJson(res, 401, { ok: false, error: "अवैध एजंट कोड किंवा PIN!" });
      }
      clearAuthFail(agRlKey);
      const mine = ORDERS.filter((o) => String(o.agentCode || "").toUpperCase() === code).slice(0, 60);
      const payouts = (Array.isArray(DB.agentPayouts) ? DB.agentPayouts : []).filter((p) => p.code === code);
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
      return sendJson(res, 200, {
        ok: true,
        agent: { code: ag.code, name: ag.name, mobile: ag.mobile, commissionPct: ag.commissionPct || 10 },
        shop: DB.meta.shop || SHOP_NAME,
        stats,
        payouts: payouts.slice(0, 20),
        orders: mine.map((o) => ({
          id: o.id, token: o.token, cardLabel: o.cardLabel, rate: o.rate,
          customerName: o.customerName, mobile: o.mobile, status: o.status, statusNote: o.statusNote || "",
          agentComm: o.agentComm || 0, hasReadyPdf: !!(o.readyFile && o.readyFile.dataUrl), ts: o.ts
        }))
      });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/agents") {
      if (!requireShopPin(req, res)) return;
      return sendJson(res, 200, { ok: true, agents: Array.isArray(DB.agents) ? DB.agents : [] });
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
        if (!code || !name || !pin) return sendJson(res, 400, { ok: false, error: "कोड, नाव व PIN आवश्यक आहे." });
        DB.agents = (Array.isArray(DB.agents) ? DB.agents : []).filter((a) => String(a.code || "").toUpperCase() !== code);
        DB.agents.push({ code, name, mobile: String(body.mobile || "").trim(), pin, commissionPct: Math.max(1, Math.min(50, Number(body.commissionPct) || 10)) });
      }
      await saveDb();
      return sendJson(res, 200, { ok: true, agents: DB.agents });
    }

    if (req.method === "GET" && u.pathname === "/api/pending-orders") {
      if (!requireShopPin(req, res)) return;
      return sendJson(res, 200, { ok: true, orders: ORDERS.filter((o) => o.status !== "Done").slice(0, 60) });
    }

    if (req.method === "GET" && u.pathname === "/api/admin/orders") {
      if (!requireShopPin(req, res)) return;
      const rzp = getRzpCreds();
      const wa = getWaCreds();
      const safeMeta = {
        ...DB.meta,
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
        cloudDb: getCloudDbKind()
      };
      const capNum = Number(DB.meta.dailyOrderCap) || 0;
      const todayCnt = ORDERS.filter((o) => o.ts && new Date(Number(o.ts)).toDateString() === new Date().toDateString()).length;
      const pool = u.searchParams.get("includeArchived") === "1" ? [...ORDERS, ...(Array.isArray(DB.archivedOrders) ? DB.archivedOrders : [])] : ORDERS;
      const out = pool.slice(0, 120).map((o) => {
        const m10 = String(o.mobile || "").replace(/\D/g, "").slice(-10);
        const linked = m10.length === 10 ? ORDERS.filter((x) => x.id !== o.id && String(x.mobile || "").endsWith(m10)).slice(0, 4).map((x) => ({ token: x.token, cardLabel: x.cardLabel, status: x.status })) : [];
        return {
          ...o,
          hasReadyPdf: !!(o.readyFile && o.readyFile.dataUrl),
          readyFileName: o.readyFile?.name || "",
          readyFile: undefined,
          hasSubmissionProof: !!(o.submissionProof && o.submissionProof.dataUrl),
          submissionProofName: o.submissionProof?.name || "",
          submissionProof: undefined,
          hasGovtChallan: !!(o.govtChallan && o.govtChallan.dataUrl),
          govtChallanName: o.govtChallan?.name || "",
          govtChallan: undefined,
          hasPickupSignature: !!o.pickupSignature,
          linkedOrders: linked
        };
      });
      safeMeta.expressFee = Number(DB.meta.expressFee) || 20;
      safeMeta.dailyOrderCap = capNum;
      safeMeta.todayOrdersCount = todayCnt;
      safeMeta.archivedCount = Array.isArray(DB.archivedOrders) ? DB.archivedOrders.length : 0;
      safeMeta.defaultPinWarning = SHOP_PIN === "4321";
      return sendJson(res, 200, { ok: true, meta: safeMeta, orders: out });
    }

    if (req.method === "POST" && u.pathname === "/api/sync-config") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 512 * 1024);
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
      if (Array.isArray(body.customCards)) {
        DB.customCards = body.customCards
          .filter((c) => c && typeof c.id === "string" && c.id.trim() && c.lbl)
          .slice(0, 60)
          .map((c) => ({
            id: String(c.id).trim(),
            cat: String(c.cat || "online").trim(),
            ic: String(c.ic || "📄").trim(),
            lbl: String(c.lbl).trim(),
            rate: Math.max(0, Number(c.rate) || 50),
            defMode: c.defMode === "pdf" ? "pdf" : "no_pdf",
            feeNote: String(c.feeNote || "").trim(),
            docs: Array.isArray(c.docs) ? c.docs.map(String) : [],
            docSlots: Array.isArray(c.docSlots) ? c.docSlots.map((d) => ({ k: String(d?.k || "दस्तऐवज"), l: String(d?.l || "📄 कागदपत्र") })) : [],
            ...(Array.isArray(c.customFields) ? { customFields: c.customFields.map(String) } : {}),
            ...(typeof c.popular === "boolean" ? { popular: c.popular } : {})
          }));
        updatedRates = true;
      }
      if (body.customSubOpts && typeof body.customSubOpts === "object") {
        const cleanSubs = {};
        Object.entries(body.customSubOpts).forEach(([cid, list]) => {
          if (!Array.isArray(list)) return;
          const valid = list.filter((s) => s && s.sid && s.lbl).slice(0, 30).map((s) => ({
            sid: String(s.sid).trim(),
            lbl: String(s.lbl).trim(),
            rate: Math.max(0, Number(s.rate) || 50),
            mode: s.mode === "pdf" ? "pdf" : "no_pdf",
            feeNote: String(s.feeNote || "").trim(),
            ...(Array.isArray(s.docs) ? { docs: s.docs.map(String) } : {}),
            ...(Array.isArray(s.docSlots) ? { docSlots: s.docSlots.map((d) => ({ k: String(d?.k || "दस्तऐवज"), l: String(d?.l || "📄 कागदपत्र") })) } : {}),
            ...(Array.isArray(s.customFields) ? { customFields: s.customFields.map(String) } : {})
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
          if (v.mode === "pdf" || v.mode === "no_pdf") row.mode = v.mode;
          if (Array.isArray(v.docs)) row.docs = v.docs.map(String).filter(Boolean).slice(0, 12);
          if (Array.isArray(v.docSlots)) row.docSlots = v.docSlots.map((d) => ({ k: String(d?.k || "दस्तऐवज"), l: String(d?.l || "📄 कागदपत्र") })).slice(0, 8);
          if (Array.isArray(v.customFields)) row.customFields = v.customFields.map(String).filter(Boolean).slice(0, 16);
          if (typeof v.popular === "boolean") row.popular = v.popular;
          if (Object.keys(row).length) cleanOv[String(k)] = row;
        });
        DB.serviceOverrides = cleanOv;
        updatedRates = true;
      }
      if (updatedRates) DB.meta.ratesUpdatedAt = Date.now();
      await saveDb({ forceMeta: true, forceRates: updatedRates });
      return sendJson(res, 200, { ok: true, cardsCount: getEffectiveCards().length, ratesCount: Object.keys(DB.rates).length, ratesUpdatedAt: DB.meta.ratesUpdatedAt || 0 });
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
      return sendJson(res, 200, { ok: true, listenerActive: isUpiListenerActive(), receipts: Array.isArray(DB.upiReceipts) ? DB.upiReceipts : [] });
    }

    if (req.method === "POST" && u.pathname === "/api/razorpay-webhook") {
      const rzp = getRzpCreds();
      const rawBuf = await new Promise((resolve) => {
        const c = []; req.on("data", (x) => c.push(x)); req.on("end", () => resolve(Buffer.concat(c))); req.on("error", () => resolve(Buffer.alloc(0)));
      });
      const sig = String(req.headers["x-razorpay-signature"] || "");
      const sec = String(process.env.RAZORPAY_WEBHOOK_SECRET || rzp.secret || "");
      if (!sec) return sendJson(res, 503, { ok: false, error: "Webhook secret not configured" });
      if (!sig) return sendJson(res, 403, { ok: false, error: "Missing webhook signature" });
      const exp = crypto.createHmac("sha256", sec).update(rawBuf).digest("hex");
      if (!safeEqualStr(exp, sig)) return sendJson(res, 403, { ok: false, error: "Invalid webhook signature" });
      try {
        const ev = JSON.parse(rawBuf.toString("utf8") || "{}");
        if (ev.event === "payment.captured") {
          const p = ev.payload?.payment?.entity || {};
          const rs = Math.round(Number(p.amount || 0) / 100);
          notifyOwnerText(`Razorpay Rs.${rs}`, `💰 Razorpay पेमेंट जमा!\nरक्कम: ₹${rs}\nपद्धत: ${p.method || "UPI"}\nID: ${p.id || ""}\nमोबाईल: ${p.contact || ""}`).catch(() => {});
        }
      } catch {}
      return sendJson(res, 200, { ok: true });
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
          ts: Number(body.ts) || Date.now()
        };
        ORDERS.unshift(ord);
      } else {
        if (body.status) ord.status = String(body.status);
        if (body.statusNote != null) ord.statusNote = String(body.statusNote).trim();
        ord.statusUpdatedAt = Number(body.statusUpdatedAt) || Date.now();
      }
      if (body.status === "Done") creditOrderLoyalty(ord);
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
      return sendJson(res, 200, { ok: true });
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
          ord.status = String(it.status);
          if (it.statusNote != null) ord.statusNote = String(it.statusNote).trim();
          ord.statusUpdatedAt = Number(it.statusUpdatedAt) || Date.now();
          if (it.details && typeof it.details === "object" && Object.keys(it.details).length && !Object.keys(ord.details || {}).length) {
            ord.details = it.details;
          }
          changed++;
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
        const fv = validateUploadDataUrl(body.dataUrl, body.mime || "", 12 * 1024 * 1024);
        if (!fv.ok) return sendJson(res, 400, { ok: false, error: fv.error });
        ord.readyFile = {
          name: String(body.fileName || `${ord.token}.pdf`).slice(0, 80),
          mime: fv.mime,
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
      const payCheck = await verifyIncomingOrderPayment(body, amt, getRzpCreds());
      if (!payCheck.ok) return sendJson(res, payCheck.status || 400, { ok: false, error: payCheck.error });
      if (payCheck.matchedRx) payCheck.matchedRx.usedByOrder = `${ord.token}_EXTRA`;
      ord.extraFeePaid = (Number(ord.extraFeePaid) || 0) + amt;
      ord.rate = (Number(ord.rate) || 0) + amt;
      ord.extraFeeReq = 0;
      if (payCheck.utrClean) ord.extraUtr = payCheck.utrClean;
      ord.statusNote = `✅ अतिरिक्त शुल्क ₹${amt} जमा (${payCheck.payMethod})`;
      await saveDb();
      notifyOwnerText(`Extra Paid #${ord.token}`, `💰 अतिरिक्त फी जमा! #${ord.token}\nनाव: ${ord.customerName}\nरक्कम: +₹${amt}`).catch(() => {});
      return sendJson(res, 200, { ok: true, paid: amt, totalRate: ord.rate });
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
      const body = await readJsonBody(req, 512 * 1024);
      const ord = ORDERS.find((o) => o.id === body.id || (body.token && String(o.token || "").toUpperCase() === String(body.token).toUpperCase().replace(/^#/, "")));
      if (!ord) return sendJson(res, 404, { ok: false, error: "ऑर्डर सापडली नाही" });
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
      await saveDb();
      return sendJson(res, 200, { ok: true, id: ord.id, token: ord.token });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/order-extra-meta") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 6 * 1024 * 1024);
      const ord = ORDERS.find((o) => o.id === body.id || (body.token && String(o.token || "").toUpperCase() === String(body.token).toUpperCase().replace(/^#/, "")));
      if (!ord) return sendJson(res, 404, { ok: false, error: "ऑर्डर सापडली नाही" });
      const base = getPortalBaseUrl(req);
      const trackUrl = base ? `${base}/track?q=${encodeURIComponent(ord.token || "")}` : `/track?q=${encodeURIComponent(ord.token || "")}`;
      if (typeof body.govtAppNo === "string" && body.govtAppNo.trim()) {
        ord.govtAppNo = body.govtAppNo.trim().slice(0, 60);
        if (ord.mobile) sendCustomerWa(ord.mobile, `🏛️ नमस्कार ${ord.customerName}, तुमच्या *${ord.cardLabel}* (#${ord.token}) चा शासकीय अर्ज क्र.: *${ord.govtAppNo}*\n🔍 स्टेटस पहा:\n${trackUrl}`).catch(() => {});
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
        if (ord.status === "Pending") ord.status = "Accepted";
        ord.statusNote = ord.statusNote || "🏛️ शासकीय पोर्टलवर अर्ज दाखल — पावती अपलोड केली आहे ✓";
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
      await saveDb();
      return sendJson(res, 200, { ok: true, govtAppNo: ord.govtAppNo || "", deliveryStatus: ord.deliveryStatus || "", govtFee: Number(ord.govtFee || 0), dueAmt: Number(ord.dueAmt || 0), hasSubmissionProof: !!(ord.submissionProof && ord.submissionProof.dataUrl), otpRequested: !!ord.otpRequested, postTrackingNo: ord.postTrackingNo || "" });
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
      return sendJson(res, 200, { ok: true, leads: Array.isArray(DB.leads) ? DB.leads : [] });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/leads") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 16 * 1024);
      const l = (Array.isArray(DB.leads) ? DB.leads : []).find((x) => x.id === body.id);
      if (l && body.status) l.status = String(body.status);
      await saveDb();
      return sendJson(res, 200, { ok: true, leads: DB.leads || [] });
    }

    if (req.method === "POST" && u.pathname === "/api/admin/bulk-orders") {
      if (!requireShopPin(req, res)) return;
      const body = await readJsonBody(req, 2 * 1024 * 1024);
      const rows = Array.isArray(body.rows) ? body.rows.slice(0, 100) : [];
      if (!rows.length) return sendJson(res, 400, { ok: false, error: "बल्क यादी रिकामी आहे." });
      const created = [];
      const cardsNow = getEffectiveCards();
      for (const [idx, r] of rows.entries()) {
        const name = String(r.customerName || r.name || "").trim();
        if (!name) continue;
        const card = cardsNow.find((c) => c.id === r.cardType || c.lbl === r.cardType) || cardsNow.find((c) => c.id === body.defaultCardType) || cardsNow[0];
        const rawRate = r.rate != null && r.rate !== "" ? Number(r.rate) : Number(card?.rate ?? 50);
        if (!Number.isFinite(rawRate) || rawRate < 0) {
          return sendJson(res, 400, { ok: false, error: `ओळ ${idx + 1}: दर अवैध किंवा ऋण आहे.` });
        }
        const mob = String(r.mobile || "").replace(/\D/g, "").slice(-10);
        const token = genWebToken();
        const ord = {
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
        };
        ORDERS.unshift(ord);
        created.push({ id: ord.id, token: ord.token, customerName: ord.customerName });
      }
      await saveDb();
      return sendJson(res, 200, { ok: true, count: created.length, created });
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
      await notifyOwnerText("Parth Cloud Backup", `💾 *Parth Online Seva — Cloud Backup Snapshot*\n🕒 ${summary.ts}\n📦 Orders: ${summary.ordersCount} | 👥 Agents: ${summary.agentsCount} | 🗄️ Vault Users: ${summary.vaultMobiles}\n\`\`\`json\n${JSON.stringify(summary.recentOrders.slice(0, 8), null, 2).slice(0, 2800)}\n\`\`\``);
      return sendJson(res, 200, { ok: true, count: summary.ordersCount });
    }

    sendJson(res, 404, { ok: false, error: "Not found" });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Parth Online Seva Public Portal running on http://0.0.0.0:${PORT}`));
}

module.exports = { server, ORDERS };
