# HSK 2.0 / 3.0 Writing Analyzer

เว็บฝึกตรวจเรียงความภาษาจีน มีระบบวิเคราะห์ด้วย Claude API และเก็บ API Key ไว้ฝั่งเซิร์ฟเวอร์เท่านั้น คะแนนเป็นคะแนนฝึกของเว็บไซต์ ไม่ใช่คะแนนทางการของ HSK/CTI

## 1) รันทดสอบในคอมพิวเตอร์

ต้องติดตั้ง Node.js 18 หรือใหม่กว่า

```bash
npm install
```

คัดลอก `.env.example` เป็น `.env` แล้วใส่ API Key ที่ได้จาก Anthropic Console:

```env
ANTHROPIC_API_KEY=ใส่คีย์ของคุณ
CLAUDE_MODEL=claude-sonnet-5-5
PORT=3000
```

จากนั้นสั่ง:

```bash
npm start
```

เปิด `http://localhost:3000` ในเบราว์เซอร์

## 2) นำขึ้นออนไลน์ด้วย Render

1. แตกไฟล์ ZIP นี้ แล้วอัปโหลดโฟลเดอร์ `hsk-analyzer` ทั้งโฟลเดอร์เข้า GitHub เป็น Repository ใหม่ (อย่าอัปโหลดไฟล์ `.env` และอย่าใส่ API Key ลงในโค้ด)
2. เข้า Render แล้วเลือก **New → Web Service** และเชื่อม Repository ของ GitHub
3. ตั้งค่าให้ตรงนี้:
   - Runtime: `Node`
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Health Check Path: `/healthz`
4. ในหน้า **Environment** เพิ่ม `ANTHROPIC_API_KEY` เป็น Secret และใส่ API Key ของคุณ
5. เพิ่ม `CLAUDE_MODEL` เป็น `claude-sonnet-5-5` (หากโมเดลนี้ไม่เปิดให้บัญชีของคุณใช้ ให้เปลี่ยนเป็นชื่อโมเดลที่แสดงใน Anthropic Console)
6. กด **Deploy Web Service** รอจนสถานะ Live แล้วเปิด URL `.onrender.com` ที่ Render ให้มา

ไฟล์ `render.yaml` ที่แนบมามีค่าตั้งต้นสำหรับ Render อยู่แล้ว แต่ API Key ต้องกรอกเองใน Environment ของ Render

## 3) ความปลอดภัยและข้อจำกัด

- ห้ามส่ง API Key ให้ผู้อื่นหรือใส่ไว้ใน `public/index.html`, GitHub หรือภาพหน้าจอ
- `.env` ถูกระบุใน `.gitignore` และ API Key ถูกอ่านจาก Environment ฝั่งเซิร์ฟเวอร์
- มี `/healthz` สำหรับตรวจสถานะบริการ และจำกัดคำขอ API เบื้องต้นต่อ IP
- การจำกัดคำขอเป็นแบบหน่วยความจำของแต่ละ instance เหมาะกับการใช้งานเริ่มต้น ไม่ใช่ระบบป้องกันการโจมตีระดับสูง
- แพ็กเกจโฮสต์ฟรีอาจพักบริการเมื่อไม่มีการใช้งาน ทำให้การเปิดครั้งแรกหลังพักใช้เวลานาน
- การวิเคราะห์ต้องใช้เครดิต/สิทธิ์ API ของ Anthropic แยกจากการใช้งาน Claude บนเว็บไซต์

## ไฟล์หลัก

- `server.js` — Express server และเชื่อมต่อ Claude API
- `rubrics.js` — เกณฑ์คะแนนตามระดับและเวอร์ชัน
- `scoring.js` — คำนวณคะแนนฝึก
- `zh-checker.js` — ตรวจภาษาจีนด้วยกฎเบื้องต้น
- `public/index.html` — หน้าเว็บไซต์
