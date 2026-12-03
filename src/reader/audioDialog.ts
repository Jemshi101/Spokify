// Shows the save-as-audio dialog (audio-panel.html, an extension page) in the top-right corner of the
// page, like the summary panel. It's an iframe so it can play and download the file, which the page's
// own origin can't. Closing it doesn't stop the saving.

let current: { host: HTMLElement; frame: HTMLIFrameElement; job: string } | null = null;

addEventListener('message', (e) => {
  const d = e.data;
  if (!current || d?.spokify !== 'audio-panel' || d.job !== current.job || e.source !== current.frame.contentWindow) return;
  if (d.close) closeAudioDialog();
  else if (typeof d.height === 'number') current.frame.style.height = `${Math.min(d.height, innerHeight - 32)}px`;
});

export function closeAudioDialog() {
  current?.host.remove();
  current = null;
}

export function openAudioDialog(job: string) {
  closeAudioDialog();
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;right:16px;top:16px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'closed' });
  const frame = document.createElement('iframe');
  frame.src = chrome.runtime.getURL(`audio-panel.html?job=${encodeURIComponent(job)}`);
  frame.title = 'Spokify: save as audio';
  frame.style.cssText =
    'display:block;border:0;width:min(380px, calc(100vw - 32px));height:190px;border-radius:14px;background:#1d1d22;color-scheme:dark;box-shadow:0 8px 28px rgba(0,0,0,.3);';
  root.appendChild(frame);
  document.documentElement.appendChild(host);
  current = { host, frame, job };
}
