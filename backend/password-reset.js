export function emailResetSettings() {
  const { RESEND_API_KEY: apiKey, RESET_EMAIL_FROM: from, APP_ORIGIN: origin } = process.env;
  if (!apiKey || !from || !origin) return null;
  try {
    const url = new URL(origin);
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    return { apiKey, from, origin: url.origin };
  } catch {
    return null;
  }
}

export async function sendResetEmail(settings, email, token) {
  const url = new URL('/?auth=1', settings.origin);
  url.hash = new URLSearchParams({ reset: token }).toString();
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${settings.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: settings.from,
      to: [email],
      subject: 'Đặt lại mật khẩu AquaAtlas Vietnam',
      text: `Mở liên kết sau để tạo mật khẩu mới: ${url}\n\nLiên kết có hiệu lực trong 30 phút. Bạn có thể bỏ qua email này nếu không yêu cầu đặt lại mật khẩu.`,
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Máy chủ email trả về HTTP ${response.status}`);
}
