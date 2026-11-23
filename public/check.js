const tg = window.Telegram?.WebApp;
tg?.ready?.();
tg?.expand?.();
const result = document.getElementById('result');
const detail = document.getElementById('detail');
const status = document.querySelector('.status');

async function check() {
  status.classList.remove('ok', 'error');
  result.textContent = 'Проверяем…';
  detail.textContent = 'Соединяемся с сервером игры';
  const started = performance.now();
  try {
    const response = await fetch(`/health?check=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const data = await response.json();
    if (!response.ok || data.ok !== true) throw new Error('Сервер не ответил');
    status.classList.add('ok');
    result.textContent = 'Сервис доступен';
    detail.textContent = `Ответ за ${Math.round(performance.now() - started)} мс через текущую сеть`;
  } catch {
    status.classList.add('error');
    result.textContent = 'Не удалось подключиться';
    detail.textContent = 'Проверьте мобильные данные и попробуйте снова';
  }
}

document.getElementById('retry').addEventListener('click', check);
check();
