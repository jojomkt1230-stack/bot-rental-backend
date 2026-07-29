const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Settings = require('../models/Settings');

const DEFAULT_SETTINGS = [
  { key: 'botStatus', value: 'online' },
  { key: 'announcement', value: '🎉 ยินดีต้อนรับสู่ระบบเช่าบอท CKRCS! สอบถามได้ที่ Discord' },
  { key: 'promptPayNumber', value: '0812345678' },
  { key: 'videoUrl', value: 'https://www.youtube.com/embed/dQw4w9WgXcQ' },
  { key: 'steps', value: [
    { id: '1', text: 'สมัครสมาชิกและล็อกอินเข้าสู่ระบบ' },
    { id: '2', text: 'เติมเพชรเข้าบัญชีผ่านเมนูเติมเงิน' },
    { id: '3', text: 'เลือกแพ็กเกจเช่าบอทที่ต้องการ' },
    { id: '4', text: 'กดดาวน์โหลดบอทและใช้งาน' },
    { id: '5', text: 'ใส่รหัสสมาชิกในโปรแกรมบอทเพื่อเปิดใช้งาน' }
  ]},
  { key: 'botName', value: 'CKRCS Bot' },
  { key: 'botVersion', value: 'v2.9.0' },
  { key: 'botDownloadUrl', value: '#' },
  { key: 'packages', value: [
    { days: 1,  diamonds: 30,  label: '1 วัน' },
    { days: 3,  diamonds: 80,  label: '3 วัน' },
    { days: 7,  diamonds: 150, label: '7 วัน' },
    { days: 30, diamonds: 500, label: '30 วัน' }
  ]}
];

async function initAdmin() {
  try {
    // Create admin user if not exists
    const existingAdmin = await User.findOne({ username: 'jojomkt1230' });
    if (!existingAdmin) {
      const hashedPassword = await bcrypt.hash(
        process.env.ADMIN_PASSWORD || 'gusgus040245',
        12
      );
      await User.create({
        username: 'jojomkt1230',
        password: hashedPassword,
        role: 'admin',
        diamonds: 99999
      });
      console.log('✅ Admin account created: jojomkt1230');
    }

    // Initialize default settings
    for (const setting of DEFAULT_SETTINGS) {
      const existing = await Settings.findOne({ key: setting.key });
      if (!existing) {
        await Settings.create(setting);
        console.log(`✅ Settings initialized: ${setting.key}`);
      }
    }
  } catch (err) {
    console.error('Error initializing admin/settings:', err);
  }
}

module.exports = { initAdmin };
