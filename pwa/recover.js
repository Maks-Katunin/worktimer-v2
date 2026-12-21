const ru = navigator.language.toLowerCase().startsWith('ru');
const status = document.querySelector('#recovery-status');
const open = document.querySelector('#open-app');
const retry = document.querySelector('#retry');
document.documentElement.lang = ru ? 'ru' : 'en';
open.textContent = ru ? 'Открыть WorkTimer' : 'Open WorkTimer';
retry.textContent = ru ? 'Повторить' : 'Retry';

function waitForState(worker, states) {
  if (!worker) throw new Error('No service worker');
  return new Promise((resolve, reject) => {
    function finish(error) {
      clearTimeout(timer);
      worker.removeEventListener('statechange', check);
      if (error) reject(error);
      else resolve();
    }
    function check() {
      if (states.includes(worker.state)) finish();
      else if (worker.state === 'redundant') finish(new Error('Update was replaced'));
    }
    const timer = setTimeout(() => finish(new Error('Update timed out')), 15000);
    worker.addEventListener('statechange', check);
    check();
  });
}

function activate(worker) {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => {
      port1.close();
      reject(new Error('Recovery worker did not respond'));
    }, 3000);
    port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      port1.close();
      if (data === 'worktimer:ready') resolve();
      else reject(new Error('Unexpected recovery response'));
    };
    worker.postMessage('worktimer:recover', [port2]);
  });
}

async function recover() {
  status.textContent = ru ? 'Обновляю файлы для офлайн-работы…' : 'Updating offline files…';
  retry.hidden = true;
  open.hidden = true;
  try {
    const registration = await navigator.serviceWorker.register(
      new URL('offline.js', import.meta.url),
      {
        updateViaCache: 'none',
      },
    );
    await registration.update();
    const worker = registration.installing ?? registration.waiting ?? registration.active;
    await waitForState(worker, ['installed', 'activating', 'activated']);
    await activate(worker);
    await waitForState(worker, ['activated']);
    status.textContent = ru ? 'WorkTimer готов к запуску.' : 'WorkTimer is ready.';
    open.hidden = false;
  } catch {
    status.textContent = ru
      ? 'Обновление недоступно. Проверьте подключение к интернету и повторите.'
      : 'The update is unavailable. Check your internet connection and retry.';
    retry.hidden = false;
  }
}

retry.addEventListener('click', recover);
void recover();
