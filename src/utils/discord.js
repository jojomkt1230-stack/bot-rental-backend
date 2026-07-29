const axios = require('axios');

const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL;

async function sendDiscordNotification(content, embeds = []) {
  if (!DISCORD_WEBHOOK_URL) {
    console.warn('⚠️  Discord webhook URL not configured');
    return;
  }
  
  try {
    await axios.post(DISCORD_WEBHOOK_URL, {
      content,
      embeds,
      username: 'CKRCS Bot System',
      avatar_url: 'https://cdn-icons-png.flaticon.com/512/2593/2593549.png'
    });
  } catch (err) {
    console.error('Discord webhook error:', err.message);
  }
}

async function notifyTopup({ username, amount, diamonds, slipImageUrl, status }) {
  const color = status === 'approved' ? 0x00ff99 : 0xff4444;
  const emoji = status === 'approved' ? '✅' : '❌';
  
  const embeds = [{
    title: `${emoji} การเติมเงิน - ${status === 'approved' ? 'สำเร็จ' : 'ผิดพลาด'}`,
    color,
    fields: [
      { name: '👤 ผู้ใช้', value: username, inline: true },
      { name: '💰 ยอดเงิน', value: `${amount} บาท`, inline: true },
      { name: '💎 เพชรที่ได้รับ', value: `${diamonds} เพชร`, inline: true }
    ],
    image: slipImageUrl ? { url: slipImageUrl } : undefined,
    timestamp: new Date().toISOString(),
    footer: { text: 'CKRCS Bot Rental System' }
  }];
  
  await sendDiscordNotification(`🔔 มีการเติมเงินจาก **${username}**`, embeds);
}

async function notifyNewUser(username) {
  const embeds = [{
    title: '🆕 สมาชิกใหม่สมัครเข้าระบบ',
    color: 0x0099ff,
    fields: [
      { name: '👤 Username', value: username, inline: true }
    ],
    timestamp: new Date().toISOString(),
    footer: { text: 'CKRCS Bot Rental System' }
  }];
  
  await sendDiscordNotification(`👋 สมาชิกใหม่: **${username}**`, embeds);
}

module.exports = { sendDiscordNotification, notifyTopup, notifyNewUser };
