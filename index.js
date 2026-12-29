/**
 * SillyTavern Extension: Cumpute Video Reactions
 * Adds a 1-click "Animate" button on character messages to render unfiltered 736p HD video + synced audio
 * ($0.04/s retail -> $0.0267/s bulk; 6 free 3s clips via Telegram API key) via https://cumpute.xyz/v1/video.
 */

const EXTENSION_NAME = 'sillytavern-cumpute-video';
const DEFAULT_SETTINGS = {
  apiBase: 'https://cumpute.xyz',
  apiKey: '',
  duration: 3,
  orientation: 'portrait',
  autoShred: true,
};

function loadSettings() {
  const ctx = window.SillyTavern?.getContext?.();
  const store = ctx?.extensionSettings;
  if (store) {
    store[EXTENSION_NAME] = { ...DEFAULT_SETTINGS, ...(store[EXTENSION_NAME] || {}) };
    return store[EXTENSION_NAME];
  }
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(EXTENSION_NAME) || '{}') };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(next) {
  const ctx = window.SillyTavern?.getContext?.();
  if (ctx?.extensionSettings) {
    ctx.extensionSettings[EXTENSION_NAME] = next;
    ctx.saveSettingsDebounced?.();
  }
  try {
    localStorage.setItem(EXTENSION_NAME, JSON.stringify(next));
  } catch {
    // ignore storage limits
  }
}

async function imageUrlToDataUri(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load character avatar (${res.status})`);
  const blob = await res.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function buildMotionPrompt(mesText, charName) {
  const clean = String(mesText || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
  return `${charName ? `${charName}: ` : ''}${clean || 'Subtle breathing, natural expression and ambient sound'}`;
}

async function animateMessage(mesEl) {
  const settings = loadSettings();
  if (!settings.apiKey?.trim()) {
    alert(
      'Set your Cumpute API key (h3_live_...) in Extensions -> Cumpute Video Reactions.\n' +
        'Sign in with Telegram (@CumputeXYZBot) at https://cumpute.xyz/account for 6 free 3s clips.',
    );
    return;
  }

  const avatarImg = mesEl.querySelector('.avatar img');
  const mesTextEl = mesEl.querySelector('.mes_text');
  const nameEl = mesEl.querySelector('.name_text');
  const prompt = buildMotionPrompt(mesTextEl?.textContent, nameEl?.textContent?.trim());

  let holder = mesEl.querySelector('.cumpute-video-holder');
  if (!holder) {
    holder = document.createElement('div');
    holder.className = 'cumpute-video-holder';
    mesEl.querySelector('.mes_block')?.appendChild(holder);
  }
  holder.innerHTML = '<div class="cumpute-video-status">Generating 736p video + audio via Cumpute…</div>';

  try {
    const base = settings.apiBase.replace(/\/+$/, '');
    const inputs = [];
    if (avatarImg?.src) {
      const dataUri = await imageUrlToDataUri(avatarImg.src);
      inputs.push({ role: 'reference_image', dataUri });
    }

    const submitRes = await fetch(`${base}/v1/video`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.apiKey.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'h3-turbo-spicy',
        mode: inputs.length > 0 ? 'ref2va' : 'text2va',
        duration: Number(settings.duration || 3),
        canvas: settings.orientation === 'landscape' ? [1280, 736] : [736, 1280],
        prompt,
        ...(inputs.length > 0 ? { inputs } : {}),
      }),
    });
    const submitData = await submitRes.json();
    if (!submitRes.ok) {
      throw new Error(submitData?.error || `HTTP ${submitRes.status}`);
    }
    const jobId = submitData.job.jobId;

    let status = submitData.job.status;
    while (status === 'queued' || status === 'running') {
      holder.innerHTML = `<div class="cumpute-video-status">Rendering clip (${status})…</div>`;
      await new Promise((r) => setTimeout(r, 3000));
      const pollRes = await fetch(`${base}/v1/jobs/${encodeURIComponent(jobId)}`, {
        headers: { Authorization: `Bearer ${settings.apiKey.trim()}` },
      });
      const pollData = await pollRes.json();
      status = pollData?.job?.status;
      if (status === 'failed') throw new Error(pollData?.job?.error || 'Generation failed');
    }

    const fileRes = await fetch(`${base}/v1/jobs/${encodeURIComponent(jobId)}/file`, {
      headers: { Authorization: `Bearer ${settings.apiKey.trim()}` },
    });
    if (!fileRes.ok) throw new Error(`Download failed (${fileRes.status})`);
    const videoBlob = await fileRes.blob();
    const blobUrl = URL.createObjectURL(videoBlob);

    holder.innerHTML = '';
    const video = document.createElement('video');
    video.src = blobUrl;
    video.controls = true;
    video.playsInline = true;
    video.loop = true;
    video.className = 'cumpute-video-player';
    holder.appendChild(video);

    if (settings.autoShred) {
      void fetch(`${base}/v1/jobs/${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${settings.apiKey.trim()}` },
      }).catch(() => {});
    }
  } catch (err) {
    holder.innerHTML = `<div class="cumpute-video-error">Cumpute error: ${err instanceof Error ? err.message : String(err)}</div>`;
  }
}

function injectMessageButtons() {
  document.querySelectorAll('#chat .mes[is_user="false"]').forEach((mesEl) => {
    const actions = mesEl.querySelector('.mes_buttons');
    if (!actions || actions.querySelector('.cumpute-animate-btn')) return;
    const btn = document.createElement('div');
    btn.className = 'mes_button cumpute-animate-btn fa-solid fa-film interactable';
    btn.title = 'Animate with Cumpute (736p + audio, $0.04/s)';
    btn.addEventListener('click', () => void animateMessage(mesEl));
    actions.prepend(btn);
  });
}

function mountSettingsPanel() {
  const container = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
  if (!container || document.getElementById('cumpute_video_settings')) return;
  const settings = loadSettings();
  const wrapper = document.createElement('div');
  wrapper.id = 'cumpute_video_settings';
  wrapper.className = 'inline-drawer';
  wrapper.innerHTML = `
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>Cumpute Video Reactions ($0.04/s)</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content">
      <label for="cumpute_api_key">API Key (<code>h3_live_...</code> — 6 free 3s clips via Telegram at <a href="https://cumpute.xyz/account" target="_blank" rel="noopener">cumpute.xyz/account</a>)</label>
      <input id="cumpute_api_key" class="text_pole" type="password" placeholder="h3_live_..." />
      <label for="cumpute_duration">Clip Duration</label>
      <select id="cumpute_duration" class="text_pole">
        <option value="3">3s ($0.12 retail / $0.08 bulk)</option>
        <option value="5">5s ($0.20 retail / $0.13 bulk)</option>
        <option value="7">7s ($0.28 retail / $0.19 bulk)</option>
        <option value="10">10s ($0.40 retail / $0.27 bulk)</option>
      </select>
      <label class="checkbox_label">
        <input id="cumpute_auto_shred" type="checkbox" />
        <span>Auto-shred remote copy immediately after download</span>
      </label>
    </div>
  `;
  container.appendChild(wrapper);

  const keyInput = wrapper.querySelector('#cumpute_api_key');
  const durSelect = wrapper.querySelector('#cumpute_duration');
  const shredInput = wrapper.querySelector('#cumpute_auto_shred');
  keyInput.value = settings.apiKey || '';
  durSelect.value = String(settings.duration || 3);
  shredInput.checked = settings.autoShred !== false;

  const persist = () =>
    saveSettings({
      ...loadSettings(),
      apiKey: keyInput.value.trim(),
      duration: Number(durSelect.value || 3),
      autoShred: shredInput.checked,
    });
  keyInput.addEventListener('change', persist);
  durSelect.addEventListener('change', persist);
  shredInput.addEventListener('change', persist);
}

(function initCumputeExtension() {
  mountSettingsPanel();
  injectMessageButtons();
  const observer = new MutationObserver(() => injectMessageButtons());
  const chatEl = document.getElementById('chat');
  if (chatEl) observer.observe(chatEl, { childList: true, subtree: true });
})();
