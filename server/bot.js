const base = token => `https://api.telegram.org/bot${token}/`;

async function call(token, method, body, signal) {
  const response = await fetch(base(token) + method, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal
  });
  const data = await response.json();
  if (!data.ok) {
    const error = new Error(`Telegram ${method}: ${data.description || response.status}`);
    error.retryAfter = data.parameters?.retry_after;
    throw error;
  }
  return data.result;
}

export async function startBot(token, appUrl) {
  const me = await call(token, 'getMe', {});
  await call(token, 'deleteWebhook', { drop_pending_updates: false });
  await call(token, 'setMyCommands', { commands: [
    { command: 'start', description: 'Открыть игру' },
    { command: 'play', description: 'Играть в Neon Surge' },
    { command: 'help', description: 'Как играть' },
    { command: 'check', description: 'Проверить доступ через мобильную сеть' }
  ] });
  await call(token, 'setChatMenuButton', { menu_button: { type: 'web_app', text: '🎮 Играть', web_app: { url: appUrl } } });
  console.log(`Telegram bot @${me.username} polling started`);
  let offset = 0;
  while (true) {
    try {
      const updates = await call(token, 'getUpdates', { offset, timeout: 30, allowed_updates: ['message'] });
      for (const update of updates) {
        offset = update.update_id + 1;
        const message = update.message;
        if (!message || message.chat.type !== 'private') continue;
        const command = (message.text || '').split(/\s+/)[0].split('@')[0];
        if (!['/start', '/play', '/help', '/check'].includes(command)) continue;
        if (command === '/check') {
          await call(token, 'sendMessage', { chat_id: message.chat.id,
            text: 'Отключи Wi-Fi и нажми кнопку ниже. Если страница открылась и показала «Сервис доступен», игра работает через текущую мобильную сеть. Бот не может определить настройки белого списка оператора напрямую.',
            reply_markup: { inline_keyboard: [[{ text: '📶 Проверить соединение', web_app: { url: `${appUrl}/check` } }]] } });
          continue;
        }
        const text = command === '/help'
          ? 'Выбери забег на 60, 90 или 180 секунд. Двигайся пальцем или WASD, собирай энергию и выбирай улучшения. Автоогонь целится в ближайшего врага.'
          : '⚡ NEON SURGE\n\nВыбери время, собери мощный билд и поднимись в отдельном рейтинге своего режима.';
        await call(token, 'sendMessage', { chat_id: message.chat.id, text,
          reply_markup: { inline_keyboard: [[{ text: '🚀 Открыть игру', web_app: { url: appUrl } }]] } });
      }
    } catch (error) {
      console.error(error.message);
      await new Promise(resolve => setTimeout(resolve, Math.min((error.retryAfter || 3) * 1000, 30000)));
    }
  }
}
