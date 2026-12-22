// Classic script loaded before /app.js. Shows uncaught failures on the page instead of only in the console.
// Contract: docs/ARCHITECTURE.md#startup-failures-and-asset-caching. Never calls the API and never changes data.
(() => {
  const ready = () => document.documentElement.dataset.appReady === 'true';
  const clean = message => String(message || 'Unknown error').replace(/^Uncaught\s+/, '').replace(/\.$/, '');
  function show(message) {
    if (!document.body) { document.addEventListener('DOMContentLoaded', () => show(message), { once: true }); return; }
    const startup = !ready();
    const banner = document.getElementById('app-error') ?? document.createElement('div');
    banner.id = 'app-error'; banner.setAttribute('role', 'alert');
    Object.assign(banner.style, { position: 'fixed', top: '0', left: '0', right: '0', zIndex: '1000', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px', padding: '12px 16px', background: '#5c1620', color: '#fff3f3', borderBottom: '2px solid #ff8a8a', font: '14px/1.4 system-ui, sans-serif' });
    const text = document.createElement('span');
    text.style.flex = '1 1 320px';
    text.textContent = startup
      ? `The canvas failed to start: ${clean(message)}. Your saved data is safe. Reload the page; if this persists, reload without the cache (Ctrl+Shift+R, or Cmd+Shift+R on macOS).`
      : `The canvas hit an unexpected error: ${clean(message)}. Saved drafts are safe. Reload if the canvas stops responding.`;
    const button = (label, action, onClick) => {
      const element = document.createElement('button'); element.type = 'button'; element.textContent = label; element.dataset.action = action; element.onclick = onClick;
      Object.assign(element.style, { font: 'inherit', padding: '4px 12px', color: '#5c1620', background: '#fff3f3', border: '0', borderRadius: '6px', cursor: 'pointer' });
      return element;
    };
    banner.replaceChildren(text, button('Reload', 'reload', () => location.reload()), ...(startup ? [] : [button('Dismiss', 'dismiss', () => banner.remove())]));
    if (!banner.isConnected) document.body.append(banner);
  }
  // Capture phase also receives load failures of <script>/<link> elements, which do not bubble.
  window.addEventListener('error', event => {
    if (event instanceof ErrorEvent) { show(event.error?.message ? `${event.error.name}: ${event.error.message}` : event.message); return; }
    const target = event.target;
    // After startup, optional loads (such as the in-page layout engine) report their own failures.
    if (!ready() && (target instanceof HTMLScriptElement || target instanceof HTMLLinkElement)) show(`Could not load ${new URL(target.src || target.href).pathname} or a module it imports`);
  }, true);
  window.addEventListener('unhandledrejection', event => show(event.reason?.message ?? String(event.reason)));
})();
