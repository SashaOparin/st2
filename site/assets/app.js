(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const PLATFORM_LABEL = { pc: 'PC', android: 'Android', ios: 'iOS' };
  const RANK_LABEL = {
    bronze: 'Bronze',
    silver: 'Silver',
    gold: 'Gold',
    phoenix: 'Phoenix',
    ranger: 'Ranger',
    champion: 'Champion',
    master: 'Master',
    elite: 'Elite',
    legend: 'Legend'
  };
  const MIC_LABEL = { yes: 'Микрофон', no: 'Без микрофона', text: 'Только текст' };

  const form = $('#squadForm');
  const platformValue = $('#platformValue');
  const micValue = $('#micValue');
  const note = $('#note');
  const noteCount = $('#noteCount');
  const screenshotInput = form.elements.screenshot;
  const screenshotPreview = $('#shotPreview');
  let screenshotData = '';
  const submitBtn = $('#submitBtn');
  const formStatus = $('#formStatus');
  const cards = $('#cards');
  const empty = $('#empty');
  const emptyText = $('#emptyText');
  const count = $('#count');
  const listStatus = $('#listStatus');
  const search = $('#search');
  const filterPlatform = $('#filterPlatform');
  const sortPlayers = $('#sortPlayers');

  const state = {
    players: [],
    loading: true,
    query: '',
    platform: 'all',
    sort: 'new'
  };

  let toastTimer = 0;

  function plural(count, one, few, many) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function toast(message) {
    const element = $('#toast');
    element.textContent = message;
    element.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => element.classList.remove('show'), 4500);
  }

  function setPlatform(value) {
    platformValue.value = value;
    $$('[data-platform]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.platform === value));
    });
  }

  function setMic(value) {
    micValue.value = value;
    $$('[data-mic]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.mic === value));
    });
  }

  function updateNoteCount() {
    noteCount.textContent = `${note.value.length}/240`;
  }

  function setError(name, message) {
    const error = form.querySelector(`[data-error="${name}"]`);
    if (error) error.textContent = message || '';
    let target = null;
    if (name === 'platform') target = platformValue;
    else if (name === 'mic') target = micValue;
    else target = form.elements[name];
    if (target) target.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function clearErrors() {
    $$('[data-error]', form).forEach((error) => {
      error.textContent = '';
    });
    $$('[aria-invalid]', form).forEach((field) => {
      field.setAttribute('aria-invalid', 'false');
    });
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    if (!copied) throw new Error('copy failed');
  }

  function createCard(player) {
    const card = document.createElement('article');
    card.className = 'card';

    const top = document.createElement('div');
    top.className = 'card-top';

    const platform = document.createElement('span');
    platform.className = 'badge platform';
    platform.textContent = PLATFORM_LABEL[player.platform] || player.platform;
    top.appendChild(platform);

    if (player.rank) {
      const rank = document.createElement('span');
      rank.className = 'badge rank';
      rank.textContent = RANK_LABEL[player.rank] || player.rank;
      top.appendChild(rank);
    }

    card.appendChild(top);

    const nick = document.createElement('h3');
    nick.textContent = player.nick;
    card.appendChild(nick);

    const meta = document.createElement('div');
    meta.className = 'meta';

    const region = document.createElement('span');
    region.textContent = player.region || 'Регион не указан';
    meta.appendChild(region);

    const mic = document.createElement('span');
    mic.textContent = MIC_LABEL[player.mic] || 'Микрофон';
    meta.appendChild(mic);

    card.appendChild(meta);

    if (player.note) {
      const noteText = document.createElement('p');
      noteText.className = 'card-note';
      noteText.textContent = player.note;
      card.appendChild(noteText);
    }

    if (player.screenshot) {
      const shotWrap = document.createElement('div');
      shotWrap.className = 'card-shot-wrap';
      const shotLabel = document.createElement('div');
      shotLabel.className = 'card-shot-label';
      shotLabel.textContent = 'Скриншот профиля';
      const shot = document.createElement('img');
      shot.className = 'card-shot';
      shot.src = player.screenshot;
      shot.alt = `Скриншот профиля ${player.nick}`;
      shot.loading = 'lazy';
      shotWrap.append(shotLabel, shot);
      card.appendChild(shotWrap);
    }

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const contact = String(player.contact || '');
    const isLink = /^(https?:\/\/|tg:\/\/|discord:\/\/)/i.test(contact) || /^(\w\.me\/|discord\.gg\/)/i.test(contact);
    const href = /^(https?:\/\/|tg:\/\/|discord:\/\/)/i.test(contact) ? contact : `https://${contact}`;

    if (isLink) {
      const link = document.createElement('a');
      link.className = 'btn btn-sm btn-ghost';
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Открыть контакт';
      actions.appendChild(link);
    } else {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-sm btn-ghost';
      button.textContent = 'Скопировать и написать';
      button.addEventListener('click', async () => {
        const message = `Привет! Увидел карточку ${player.nick} в ST2 Squad Finder. Давай зайдём в матч?`;
        const text = `${contact}\n${message}`;
        try {
          await copyText(text);
          toast('Контакт и сообщение скопированы. Открой Telegram или Discord и пришли.');
        } catch (error) {
          window.prompt('Скопируй контакт и сообщение', text);
        }
      });
      actions.appendChild(button);
    }

    card.appendChild(actions);
    return card;
  }

  function skeletonCards() {
    for (let index = 0; index < 4; index += 1) {
      const skeleton = document.createElement('div');
      skeleton.className = 'card skeleton';
      skeleton.setAttribute('aria-hidden', 'true');
      skeleton.innerHTML = '<div class="skeleton-line"></div><div class="skeleton-line short"></div><div class="skeleton-line"></div>';
      cards.appendChild(skeleton);
    }
  }

  function visiblePlayers() {
    const query = state.query.trim().toLowerCase();
    const list = state.players.filter((player) => {
      const platformOk = state.platform === 'all' || player.platform === state.platform;
      const haystack = [
        player.nick,
        player.contact,
        player.region,
        player.note,
        PLATFORM_LABEL[player.platform] || '',
        RANK_LABEL[player.rank] || '',
        MIC_LABEL[player.mic] || ''
      ]
        .join(' ')
        .toLowerCase();
      return platformOk && (!query || haystack.includes(query));
    });

    if (state.sort === 'nick') {
      list.sort((a, b) => String(a.nick || '').localeCompare(String(b.nick || ''), 'ru'));
    } else if (state.sort === 'platform') {
      list.sort((a, b) =>
        String(a.platform || '').localeCompare(String(b.platform || '')) ||
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
    } else {
      list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }

    return list;
  }

  function render() {
    const statCount = $('#statCount');
    if (statCount) statCount.textContent = String(state.players.length);

    if (state.loading) {
      cards.replaceChildren();
      skeletonCards();
      empty.hidden = true;
      listStatus.textContent = '';
      count.textContent = '—';
      return;
    }

    const list = visiblePlayers();

    if (!state.players.length) {
      cards.replaceChildren();
      empty.hidden = false;
      emptyText.textContent = 'База пуста. Заполни первую карточку — и станешь началом.';
      count.textContent = '0 игроков';
      listStatus.textContent = '';
      return;
    }

    if (!list.length) {
      cards.replaceChildren();
      empty.hidden = false;
      emptyText.textContent = 'Под этот запрос никого не нашлось. Попробуй другой ник или сбрось фильтры.';
      count.textContent = '0 игроков';
      listStatus.textContent = '';
      return;
    }

    empty.hidden = true;
    count.textContent = `${list.length} ${plural(list.length, 'игрок', 'игрока', 'игроков')}`;
    listStatus.textContent = '';

    const fragment = document.createDocumentFragment();
    list.forEach((player) => fragment.appendChild(createCard(player)));
    cards.replaceChildren(fragment);
  }

  async function loadPlayers() {
    state.loading = true;
    render();

    try {
      const response = await fetch('api/players', {
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      state.players = Array.isArray(data) ? data : Array.isArray(data.players) ? data.players : [];
    } catch (error) {
      state.players = [];
      listStatus.textContent = 'Не удалось загрузить базу. Проверь связь и обнови страницу.';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-sm btn-ghost';
      retry.textContent = 'Обновить';
      retry.addEventListener('click', () => {
        listStatus.textContent = '';
        loadPlayers();
      });
      listStatus.appendChild(retry);
    } finally {
      state.loading = false;
      render();
    }
  }

  $$('[data-platform]').forEach((button) => {
    button.addEventListener('click', () => setPlatform(button.dataset.platform));
  });

  $$('[data-mic]').forEach((button) => {
    button.addEventListener('click', () => setMic(button.dataset.mic));
  });

  note.addEventListener('input', updateNoteCount);

  function compressScreenshot(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const maxSide = 1600;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0b0f12';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (dataUrl.length > 2.5 * 1024 * 1024) {
          reject(new Error('too-large'));
          return;
        }
        resolve(dataUrl);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('image'));
      };
      img.src = url;
    });
  }

  screenshotInput.addEventListener('change', async () => {
    const file = screenshotInput.files && screenshotInput.files[0];
    screenshotData = '';
    if (screenshotPreview) {
      screenshotPreview.removeAttribute('src');
      screenshotPreview.hidden = true;
    }
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      setError('screenshot', 'Формат JPG, PNG или WebP');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('screenshot', 'Файл больше 10 МБ');
      return;
    }
    try {
      screenshotData = await compressScreenshot(file);
      if (screenshotPreview) {
        screenshotPreview.src = screenshotData;
        screenshotPreview.hidden = false;
      }
      setError('screenshot', '');
    } catch (error) {
      setError('screenshot', 'Не удалось прочитать картинку');
    }
  });

  search.addEventListener('input', (event) => {
    state.query = event.target.value;
    render();
  });

  filterPlatform.addEventListener('change', (event) => {
    state.platform = event.target.value;
    render();
  });

  sortPlayers.addEventListener('change', (event) => {
    state.sort = event.target.value;
    render();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();
    formStatus.textContent = '';
    formStatus.classList.remove('is-ok');

    const data = {
      nick: form.elements.nick.value.trim(),
      platform: platformValue.value,
      rank: form.elements.rank.value,
      region: form.elements.region.value.trim(),
      mic: micValue.value,
      contact: form.elements.contact.value.trim(),
      note: form.elements.note.value.trim(),
      screenshot: screenshotData,
      website: form.elements.website.value
    };

    if (data.website) {
      formStatus.textContent = 'Форма не принимает автоматические отправки.';
      return;
    }

    let valid = true;
    if (data.nick.length < 2 || data.nick.length > 24) {
      setError('nick', 'Ник должен быть от 2 до 24 символов');
      valid = false;
    }
    if (data.contact.length < 3 || data.contact.length > 120) {
      setError('contact', 'Контакт должен быть от 3 до 120 символов');
      valid = false;
    }
    if (!screenshotData) {
      setError('screenshot', 'Добавь скриншот профиля');
      valid = false;
    }

    if (!valid) {
      const firstInvalid = form.querySelector('[aria-invalid="true"]');
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Отправляю...';

    try {
      const response = await fetch('api/players', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(data)
      });

      let payload = {};
      try {
        payload = await response.json();
      } catch (parseError) {
        payload = {};
      }

      if (!response.ok) {
        throw new Error(payload.error || 'Не удалось отправить карточку.');
      }

      state.players.unshift(payload.player);
      form.reset();
      setPlatform('pc');
      setMic('yes');
      form.elements.rank.value = 'bronze';
      form.elements.note.value = '';
      updateNoteCount();
      screenshotData = '';
      if (screenshotPreview) {
        screenshotPreview.removeAttribute('src');
        screenshotPreview.hidden = true;
      }

      search.value = '';
      filterPlatform.value = 'all';
      sortPlayers.value = 'new';
      state.query = '';
      state.platform = 'all';
      state.sort = 'new';

      render();
      $('#players').scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast('Карточка опубликована. Тебя видны в списке.');
    } catch (error) {
      formStatus.textContent = error.message || 'Не удалось отправить карточку.';
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Опубликовать карточку';
    }
  });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion || !('IntersectionObserver' in window)) {
    $$('.reveal').forEach((element) => element.classList.add('is-in'));
  } else {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    $$('.reveal').forEach((element) => observer.observe(element));
  }

  const year = $('#year');
  if (year) year.textContent = String(new Date().getFullYear());

  setPlatform('pc');
  setMic('yes');
  updateNoteCount();
  loadPlayers();
})();
