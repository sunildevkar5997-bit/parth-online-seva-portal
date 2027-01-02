# Parth Online Seva — Direct Public Web Link Kit (Render / Railway १-क्लिक Deploy)

हे पॅकेज कोणत्याही बाहेरील NPM पॅकेजशिवाय (`Zero Dependencies`) चालते — म्हणजे तुम्ही घरबसल्या **Render** किंवा **Railway** वर मोफत टाकून ग्राहकांसाठी कायमची **`https://your-shop.onrender.com`** लिंक मिळवू शकता.

---

## पर्याय A: Render.com वर मोफत Permanent Web Link (सोपी पद्धत)
1. **GitHub खाते** उघडा व एक नवीन Private/Public Repository (`parth-seva-portal`) तयार करा.
2. या ZIP मधील सर्व फाईल्स (`server.js`, `package.json`, `render.yaml`, `Dockerfile`, `public/`) त्या Repo मध्ये Upload करा.
3. **[render.com](https://render.com)** वर जा → **New + → Blueprint** किंवा **Web Service** निवडा आणि तुमचा GitHub Repo जोडा (`render.yaml` आपोआप सेटिंग उचलेल!).
4. **Environment Variables** मध्ये खालील माहिती भरा:
   - `SHOP_NAME` = `PARTH ONLINE SEVA`
   - `SHOP_UPI` = तुमचा UPI ID (उदा. `parth@okaxis`)
   - `SHOP_PIN` = अ‍ॅपमधून Sync करण्यासाठी गुप्त पिन (उदा. `4321`)
   - `RAZORPAY_KEY_ID` व `RAZORPAY_KEY_SECRET` (ऑनलाईन पेमेंटसाठी; ऐच्छिक)
5. **Deploy** दाबा! १ मिनिटात तुम्हाला कायमची **`https://parth-online-seva-portal-k6r7.onrender.com`** लिंक मिळेल.

## पर्याय B: Railway.app वर Deploy
1. **[railway.app](https://railway.app)** वर **New Project → Deploy from GitHub Repo** निवडा (`railway.json` आणि `Dockerfile` आधीच तयार आहेत).
2. Variables मध्ये `SHOP_PIN`, `SHOP_UPI`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` टाकून **Generate Domain** करा.

---

## नवीन सुविधा (v52.3+)
- **ग्राहक ऑर्डर ट्रॅकर (`/track`)**: ग्राहक टोकन (`#WEB-101`) किंवा मोबाईल नं. टाकून अर्जाची स्थिती पाहू शकतात आणि तयार झालेली PDF थेट डाउनलोड करू शकतात.
- **लॅपटॉप / PC Web Admin Panel (`/admin`)**: तुमचा `SHOP_PIN` टाकून कोणत्याही ब्राउझरवरून सर्व ऑर्डर्स पाहणे, कागदपत्रे डाउनलोड करणे, तयार PDF अपलोड करणे व दुकानाचे बॅनर बदलणे.
- **डिजिटल सही व फोटो कॉम्प्रेशन**: ग्राहक थेट स्क्रीनवर बोटाने सही काढून PAN / दाखल्यासाठी जोडू शकतात.
- **कायमचा डेटाबेस (`data/portal_db.json`)**: ऑर्डर्स व अ‍ॅपमधून सिंक केलेले ५९ दर सेव्ह राहतात (`POST /api/sync-config`).

## अ‍ॅपशी जोडणे (`Parth Online Seva` / `Parth Seva POS`)
1. अ‍ॅप उघडून **`🌐 लिंक डॅशबोर्ड → 🌐 Public`** टॅब उघडा.
2. वरील मिळालेला URL (`https://...onrender.com`) आणि तुमचा `SHOP_PIN` (`4321`) सेव्ह करा.
3. **`⬆️ अ‍ॅपचे ५९ दर वेबसाइटवर पाठवा`** दाबून सर्व दर सिंक करा, आणि **`🔄 ऑर्डर्स आणा`** दाबून Paid ऑर्डर्स फोनवर घ्या!

## लोकल टेस्टिंग
```bash
npm start
# तपासा: http://localhost:3000  आणि  http://localhost:3000/health
```
