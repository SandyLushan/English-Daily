(() => {
  const LESSON_CACHE_NAME = 'english-daily-lessons-v2';
  const DONE_KEY = 'ed_completed_days_v1';
  const VOCAB_KEY = 'ed_saved_vocab_v1';
  const THEME_KEY = 'ed_theme_v1';

  // Service Worker registration
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Offline banner
  function syncOnlineState() {
    const banner = document.getElementById('offline-banner');
    if (banner) banner.classList.toggle('hidden', navigator.onLine);
  }
  window.addEventListener('online', syncOnlineState);
  window.addEventListener('offline', syncOnlineState);
  syncOnlineState();

  // Theme handling
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const initial = saved || (prefersDark ? 'dark' : 'light');
    applyTheme(initial);
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.addEventListener('click', () => {
        const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        localStorage.setItem(THEME_KEY, next);
        applyTheme(next);
      });
    }
  }

  function applyTheme(mode) {
    document.documentElement.setAttribute('data-theme', mode);
    const btn = document.getElementById('theme-toggle');
    if (btn) btn.textContent = mode === 'dark' ? '☀️' : '🌙';
  }

  // Local storage helpers
  function getCompletedDays() {
    try { return JSON.parse(localStorage.getItem(DONE_KEY) || '[]'); } catch { return []; }
  }
  function toggleCompletedDay(slug) {
    const list = new Set(getCompletedDays());
    if (list.has(slug)) list.delete(slug);
    else list.add(slug);
    localStorage.setItem(DONE_KEY, JSON.stringify([...list]));
    return list.has(slug);
  }
  function getSavedVocab() {
    try { return JSON.parse(localStorage.getItem(VOCAB_KEY) || '[]'); } catch { return []; }
  }
  function toggleSavedVocab(item) {
    const list = getSavedVocab();
    const idx = list.findIndex((v) => v.term === item.term);
    let saved = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.unshift({
        term: item.term,
        zh: item.zh,
        native_tip: item.cet6_vs_native?.native || '',
        example: item.daily_example?.en || '',
        day: item.day || ''
      });
      saved = true;
    }
    localStorage.setItem(VOCAB_KEY, JSON.stringify(list));
    return saved;
  }

  // Offline caching helper for a lesson
  async function cacheLessonAssets(urls, btnEl) {
    if (!('caches' in window)) {
      if (btnEl) btnEl.textContent = '不支持缓存';
      return;
    }
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = '缓存中...';
    }
    try {
      const cache = await caches.open(LESSON_CACHE_NAME);
      await Promise.all(
        urls.map(async (u) => {
          const req = new Request(u, { cache: 'reload' });
          const res = await fetch(req);
          if (res.ok) await cache.put(u, res);
        })
      );
      if (btnEl) {
        btnEl.textContent = '✓ 已离线缓存';
        btnEl.classList.add('btn-success');
      }
    } catch {
      if (btnEl) btnEl.textContent = '⚠️ 需联网缓存';
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  async function isLessonCached(urls) {
    if (!('caches' in window) || !urls.length) return false;
    const cache = await caches.open(LESSON_CACHE_NAME);
    const checks = await Promise.all(urls.map((u) => cache.match(u)));
    return checks.every(Boolean);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function speakText(text) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices() || [];
    const preferred =
      voices.find((v) => /en[-_]US/i.test(v.lang) && /(Ava|Samantha.*Enhanced|Siri|Google US|Aria|Jenny)/i.test(v.name)) ||
      voices.find((v) => /en[-_]US/i.test(v.lang));
    if (preferred) u.voice = preferred;
    u.lang = 'en-US';
    u.rate = 0.94;
    window.speechSynthesis.speak(u);
  }

  // ==================== HOME PAGE ====================
  async function initHomePage() {
    const latestEl = document.getElementById('latest-lesson-container');
    const listEl = document.getElementById('lesson-list');
    const savedEl = document.getElementById('saved-vocab-list');

    const completed = new Set(getCompletedDays());
    const savedVocab = getSavedVocab();
    document.getElementById('stat-done').textContent = completed.size;
    document.getElementById('stat-saved').textContent = savedVocab.length;

    if (savedVocab.length) {
      savedEl.innerHTML = savedVocab
        .map(
          (v) => `
          <div style="padding:10px 0;border-bottom:1px solid var(--border);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <strong style="color:var(--accent);font-size:15px;">${escapeHtml(v.term)}</strong>
              <button class="btn btn-sm" data-speak="${escapeHtml(v.term)}">🔊</button>
            </div>
            <div class="muted">${escapeHtml(v.zh)}</div>
            ${v.example ? `<div style="font-size:13px;margin-top:4px;">${escapeHtml(v.example)}</div>` : ''}
          </div>`
        )
        .join('');
      savedEl.querySelectorAll('[data-speak]').forEach((b) =>
        b.addEventListener('click', () => speakText(b.dataset.speak))
      );
    }

    try {
      const res = await fetch('./lessons/index.json');
      const data = await res.json();
      const lessons = data.lessons || [];
      document.getElementById('stat-total').textContent = lessons.length;
      if (data.updated_at) {
        document.getElementById('updated-at').textContent = `更新于 ${data.updated_at.slice(0, 10)}`;
      }

      if (!lessons.length) {
        latestEl.innerHTML = '<div class="card">暂无课程，等待首次生成。</div>';
        return;
      }

      const latest = lessons[0];
      const latestAssets = [`./${latest.json_path}`, ...latest.audio_files.map((a) => `./${a}`)];
      const isDone = completed.has(latest.slug);

      latestEl.innerHTML = `
        <section class="card hero-card">
          <div class="meta-row">
            <span class="badge badge-accent">今日课程 · Day ${String(latest.day).padStart(2, '0')}</span>
            <span class="badge badge-ted">TED · ${escapeHtml(latest.ted.duration || '')}</span>
            <span class="badge badge-muted">${escapeHtml(latest.stage || '')}</span>
            ${isDone ? '<span class="badge badge-success">✓ 已打卡</span>' : ''}
          </div>
          <h2>${escapeHtml(latest.title)}</h2>
          <p class="muted" style="margin:0 0 8px;">
            🎙️ <strong>${escapeHtml(latest.ted.title)}</strong> — ${escapeHtml(latest.ted.speaker)}<br/>
            🧭 生活场景：${escapeHtml(latest.life_scene)}
          </p>
          <div class="meta-row">
            ${(latest.vocab_preview || []).map((t) => `<span class="badge badge-muted">${escapeHtml(t)}</span>`).join('')}
          </div>
          <div class="cta-row">
            <a class="btn btn-primary" href="./lesson.html?day=${encodeURIComponent(latest.slug)}">🎧 开始今日 25 分钟学习</a>
            <button id="home-cache-latest" class="btn">⬇️ 离线缓存本课（含音频）</button>
          </div>
        </section>`;

      const cacheBtn = document.getElementById('home-cache-latest');
      if (await isLessonCached(latestAssets)) {
        cacheBtn.textContent = '✓ 已离线缓存（地铁可用）';
        cacheBtn.classList.add('btn-success');
      }
      cacheBtn.addEventListener('click', () => cacheLessonAssets(latestAssets, cacheBtn));

      listEl.innerHTML = lessons
        .map((item) => {
          const done = completed.has(item.slug);
          return `
            <a href="./lesson.html?day=${encodeURIComponent(item.slug)}" style="display:block;padding:12px 0;border-bottom:1px solid var(--border);color:inherit;">
              <div class="lesson-list-item">
                <div>
                  <div class="meta-row" style="margin-bottom:4px;">
                    <span class="badge badge-accent">Day ${String(item.day).padStart(2, '0')}</span>
                    <span class="badge badge-muted">${escapeHtml(item.date || '')}</span>
                    ${done ? '<span class="badge badge-success">✓ 已完成</span>' : ''}
                  </div>
                  <div style="font-weight:700;font-size:15px;">${escapeHtml(item.title)}</div>
                  <div class="muted" style="font-size:13px;">TED: ${escapeHtml(item.ted.title)} · ${escapeHtml(item.life_scene)}</div>
                </div>
                <span style="color:var(--text-muted);font-size:18px;">›</span>
              </div>
            </a>`;
        })
        .join('');
    } catch {
      latestEl.innerHTML = '<div class="card">无法加载课程列表，请联网刷新一次以建立本地缓存。</div>';
    }
  }

  // ==================== LESSON PAGE ====================
  async function initLessonPage() {
    const params = new URLSearchParams(window.location.search);
    let slug = params.get('day');
    if (!slug) {
      try {
        const idx = await (await fetch('./lessons/index.json')).json();
        slug = idx.lessons?.[0]?.slug || 'day-001';
      } catch {
        slug = 'day-001';
      }
    }

    const jsonUrl = `./lessons/${slug}/lesson.json`;
    let lesson;
    try {
      lesson = await (await fetch(jsonUrl)).json();
    } catch {
      document.getElementById('panel-listening').innerHTML =
        '<div class="card">当前离线且尚未缓存本课，请联网打开一次并点击右上角「缓存」。</div>';
      return;
    }

    document.title = `Day ${String(lesson.day).padStart(2, '0')} · ${lesson.title}`;
    document.getElementById('lesson-top-title').textContent = `Day ${String(lesson.day).padStart(2, '0')} · ${lesson.life_scene}`;
    document.getElementById('lesson-top-sub').textContent = `${lesson.date} · ${lesson.stage}`;

    // Build track list & cache URLs
    const tracks = (lesson.audio_tracks || []).map((t) => ({
      ...t,
      url: `./lessons/${slug}/${t.file}`
    }));
    const cuesUrl = `./lessons/${slug}/audio/cues.json`;
    let cues = {};
    try {
      const cuesRes = await fetch(cuesUrl);
      if (cuesRes.ok) cues = (await cuesRes.json()).tracks || {};
    } catch {}

    const assetUrls = [jsonUrl, cuesUrl, ...tracks.map((t) => t.url)];

    const cacheBtn = document.getElementById('cache-btn');
    if (await isLessonCached(assetUrls)) {
      cacheBtn.textContent = '✓ 已缓存';
      cacheBtn.classList.add('btn-success');
    } else if (navigator.onLine) {
      // Silently pre-cache this lesson & audio when opened online
      cacheLessonAssets(assetUrls, cacheBtn);
    }
    cacheBtn.addEventListener('click', () => cacheLessonAssets(assetUrls, cacheBtn));

    // Tabs
    const tabBtns = document.querySelectorAll('.tab-btn');
    const panels = {
      listening: document.getElementById('panel-listening'),
      reading: document.getElementById('panel-reading'),
      vocab: document.getElementById('panel-vocab'),
      speaking: document.getElementById('panel-speaking')
    };
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        tabBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        Object.entries(panels).forEach(([k, p]) => p.classList.toggle('active', k === btn.dataset.tab));
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    // Audio player setup
    const audioApi = initAudioDock(tracks, cues);

    // Render all 4 modules
    renderListening(panels.listening, lesson, audioApi);
    renderReading(panels.reading, lesson, audioApi);
    renderVocab(panels.vocab, lesson, audioApi);
    renderSpeaking(panels.speaking, lesson, slug, audioApi);
  }

  function initAudioDock(tracks, cues = {}) {
    const audio = document.getElementById('audio-el');
    const pillsEl = document.getElementById('track-pills');
    const playBtn = document.getElementById('audio-play');
    const backBtn = document.getElementById('audio-back');
    const fwdBtn = document.getElementById('audio-fwd');
    const speedBtn = document.getElementById('audio-speed');
    const range = document.getElementById('audio-range');
    const curEl = document.getElementById('audio-cur');
    const durEl = document.getElementById('audio-dur');
    const nameEl = document.getElementById('audio-track-name');

    const speeds = [0.75, 0.85, 1.0, 1.15];
    let speedIdx = 2;
    let activeId = tracks[0]?.id || null;
    let clipStopAt = null;

    function selectTrack(id, autoplay = false, seekTo = null, stopAt = null) {
      const tr = tracks.find((t) => t.id === id) || tracks[0];
      if (!tr) return;
      clipStopAt = stopAt;
      const switching = activeId !== tr.id || !audio.src;
      activeId = tr.id;
      nameEl.textContent = tr.label;
      pillsEl.querySelectorAll('.track-pill').forEach((p) =>
        p.classList.toggle('active', p.dataset.trackId === tr.id)
      );

      const startPlayback = () => {
        audio.playbackRate = speeds[speedIdx];
        if (seekTo !== null) audio.currentTime = seekTo;
        if (autoplay) audio.play().catch(() => {});
      };

      if (switching) {
        audio.src = tr.url;
        audio.load();
        if (seekTo !== null || autoplay) {
          audio.addEventListener('loadedmetadata', startPlayback, { once: true });
        }
      } else {
        startPlayback();
      }
    }

    function playCue(trackId, index, fallbackText = '') {
      const seg = cues?.[trackId]?.[index];
      if (seg) {
        selectTrack(trackId, true, seg.start, seg.end + 0.08);
      } else if (fallbackText) {
        speakText(fallbackText);
      }
    }

    pillsEl.innerHTML = tracks
      .map(
        (t, i) =>
          `<button class="track-pill ${i === 0 ? 'active' : ''}" data-track-id="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`
      )
      .join('');
    pillsEl.querySelectorAll('.track-pill').forEach((p) =>
      p.addEventListener('click', () => selectTrack(p.dataset.trackId, true))
    );

    if (tracks.length) selectTrack(tracks[0].id, false);

    playBtn.addEventListener('click', () => {
      clipStopAt = null;
      if (audio.paused) audio.play().catch(() => {});
      else audio.pause();
    });
    audio.addEventListener('play', () => { playBtn.textContent = '⏸'; });
    audio.addEventListener('pause', () => { playBtn.textContent = '▶'; });
    audio.addEventListener('ended', () => { clipStopAt = null; playBtn.textContent = '▶'; });

    backBtn.addEventListener('click', () => {
      clipStopAt = null;
      audio.currentTime = Math.max(0, audio.currentTime - 5);
    });
    fwdBtn.addEventListener('click', () => {
      clipStopAt = null;
      audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
    });
    speedBtn.addEventListener('click', () => {
      speedIdx = (speedIdx + 1) % speeds.length;
      audio.playbackRate = speeds[speedIdx];
      speedBtn.textContent = `${speeds[speedIdx]}x`;
    });

    audio.addEventListener('loadedmetadata', () => {
      durEl.textContent = formatTime(audio.duration);
      range.max = audio.duration || 100;
    });
    audio.addEventListener('timeupdate', () => {
      curEl.textContent = formatTime(audio.currentTime);
      if (!range.matches(':active')) range.value = audio.currentTime;
      if (clipStopAt !== null && audio.currentTime >= clipStopAt) {
        audio.pause();
        clipStopAt = null;
      }
    });
    range.addEventListener('input', () => {
      clipStopAt = null;
      audio.currentTime = Number(range.value);
    });

    return { selectTrack, playCue };
  }

  function renderQuizHtml(questions, prefix) {
    return questions
      .map(
        (q, qi) => `
        <div class="quiz-item" data-quiz="${prefix}-${qi}">
          <div style="font-weight:700;font-size:15px;">Q${qi + 1}. ${escapeHtml(q.question)}</div>
          <div class="quiz-options">
            ${q.options
              .map(
                (opt, oi) =>
                  `<button class="quiz-opt" data-qi="${qi}" data-oi="${oi}" data-ans="${q.answer_index}">${String.fromCharCode(65 + oi)}. ${escapeHtml(opt)}</button>`
              )
              .join('')}
          </div>
          <div class="quiz-explain hidden">${escapeHtml(q.explanation)}</div>
        </div>`
      )
      .join('');
  }

  function bindQuizEvents(container) {
    container.querySelectorAll('.quiz-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = btn.closest('.quiz-item');
        const ans = Number(btn.dataset.ans);
        const oi = Number(btn.dataset.oi);
        item.querySelectorAll('.quiz-opt').forEach((b) => {
          b.classList.remove('correct', 'wrong');
          if (Number(b.dataset.oi) === ans) b.classList.add('correct');
        });
        if (oi !== ans) btn.classList.add('wrong');
        item.querySelector('.quiz-explain').classList.remove('hidden');
      });
    });
  }

  function renderListening(container, lesson, audioApi) {
    const L = lesson.listening || {};
    const ted = lesson.ted || {};
    const clozeHtml = (L.cloze_items || [])
      .map((item, idx) => {
        const rendered = escapeHtml(item.sentence).replace(
          /\{\{([^}]+)\}\}/g,
          (_, word) =>
            `<span class="cloze-blank" data-answer="${word}">点击揭晓</span>`
        );
        return `
          <div class="paragraph-block">
            <div class="en-text" style="font-size:16px;"><strong>${idx + 1}.</strong> ${rendered}</div>
            <div class="muted" style="font-size:13px;">🗣️ 连读/弱读提示：${escapeHtml(item.phonetics_tip)}</div>
          </div>`;
      })
      .join('');

    container.innerHTML = `
      <div class="card hero-card">
        <div class="meta-row">
          <span class="badge badge-ted">TED 原声演讲</span>
          <span class="badge badge-muted">⏱ ${escapeHtml(ted.duration)}</span>
          <span class="badge badge-accent">预计 5–7 分钟</span>
        </div>
        <h2>${escapeHtml(ted.title)}</h2>
        <p class="muted" style="margin:0 0 10px;">演讲者：<strong>${escapeHtml(ted.speaker)}</strong> · ${escapeHtml(ted.context)}</p>
        <div class="cta-row">
          <button id="play-ted-normal" class="btn btn-primary">▶ 离线常速盲听（1.0x）</button>
          <button id="play-ted-slow" class="btn">🐢 离线慢速精听</button>
          ${ted.url ? `<a class="btn btn-ted" href="${escapeHtml(ted.url)}" target="_blank" rel="noopener">🎬 观看 TED 原片</a>` : ''}
        </div>
        ${L.ted_focus_note ? `<p class="muted" style="margin:10px 0 0;font-size:13px;">📌 原片精听指引：${escapeHtml(L.ted_focus_note)}</p>` : ''}
      </div>

      <div class="card">
        <h3>🎯 盲听理解自测（先不看原文）</h3>
        ${renderQuizHtml(L.comprehension_questions || [], 'listen')}
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3 style="margin:0;">✍️ 地铁挖空精听（点击虚线框核对）</h3>
          <button id="reveal-all-cloze" class="btn btn-sm">全部揭晓</button>
        </div>
        ${clozeHtml}
      </div>`;

    bindQuizEvents(container);
    container.querySelector('#play-ted-normal')?.addEventListener('click', () => audioApi.selectTrack('ted_normal', true));
    container.querySelector('#play-ted-slow')?.addEventListener('click', () => audioApi.selectTrack('ted_slow', true));
    container.querySelectorAll('.cloze-blank').forEach((el) => {
      el.addEventListener('click', () => {
        el.classList.toggle('revealed');
        el.textContent = el.classList.contains('revealed') ? el.dataset.answer : '点击揭晓';
      });
    });
    container.querySelector('#reveal-all-cloze')?.addEventListener('click', () => {
      container.querySelectorAll('.cloze-blank').forEach((el) => {
        el.classList.add('revealed');
        el.textContent = el.dataset.answer;
      });
    });
  }

  function renderReading(container, lesson, audioApi) {
    const R = lesson.reading || {};
    const terms = (lesson.vocabulary || []).map((v) => v.term).filter(Boolean);

    function highlightTerms(text) {
      let safe = escapeHtml(text);
      terms.forEach((t) => {
        const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        safe = safe.replace(new RegExp(`(${escaped})`, 'gi'), '<span class="hl-term">$1</span>');
      });
      return safe;
    }

    const parasHtml = (R.paragraphs || [])
      .map(
        (p, idx) => `
        <div class="paragraph-block">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <span class="badge badge-muted">第 ${idx + 1} 段</span>
            <button class="btn btn-sm" data-para-play="${idx}">🔊 听本段</button>
          </div>
          <p class="en-text">${highlightTerms(p.en)}</p>
          <p class="zh-text reading-zh hidden">${escapeHtml(p.zh)}</p>
        </div>`
      )
      .join('');

    container.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
          <div>
            <span class="badge badge-accent">TED 核心精读</span>
            <span class="badge badge-muted">约 ${escapeHtml(R.word_count || '')} 词</span>
          </div>
          <div style="display:flex;gap:6px;">
            <button id="reading-play-btn" class="btn btn-sm">▶ 边听边读</button>
            <button id="toggle-reading-zh" class="btn btn-sm">显示中文精译</button>
          </div>
        </div>
        <h2>${escapeHtml(R.headline || lesson.title)}</h2>
        <p class="muted" style="margin:0 0 14px;">${escapeHtml(R.lead || '')}</p>
        ${parasHtml}
      </div>

      <div class="card">
        <h3>🧠 精读理解与表达赏析</h3>
        ${renderQuizHtml(R.questions || [], 'read')}
      </div>`;

    bindQuizEvents(container);
    container.querySelector('#reading-play-btn')?.addEventListener('click', () => audioApi.selectTrack('ted_normal', true));
    container.querySelectorAll('[data-para-play]').forEach((b) =>
      b.addEventListener('click', () => audioApi.playCue('ted_normal', Number(b.dataset.paraPlay)))
    );
    const zhBtn = container.querySelector('#toggle-reading-zh');
    zhBtn?.addEventListener('click', () => {
      const zhEls = container.querySelectorAll('.reading-zh');
      const showing = zhEls[0]?.classList.contains('hidden');
      zhEls.forEach((el) => el.classList.toggle('hidden', !showing));
      zhBtn.textContent = showing ? '隐藏中文精译' : '显示中文精译';
    });
  }

  function renderVocab(container, lesson, audioApi) {
    const savedSet = new Set(getSavedVocab().map((v) => v.term));
    const vocabList = lesson.vocabulary || [];
    const reviews = lesson.review_words || [];

    const cardsHtml = vocabList
      .map((v, idx) => {
        const isSaved = savedSet.has(v.term);
        return `
          <div class="card">
            <div class="vocab-header">
              <div>
                <h3 class="vocab-term">${idx + 1}. ${escapeHtml(v.term)}</h3>
                <div class="vocab-ipa">${escapeHtml(v.ipa || '')} · ${escapeHtml(v.pos || '')} · <strong>${escapeHtml(v.zh)}</strong></div>
              </div>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-sm" data-vocab-play="${idx}" data-speak="${escapeHtml(v.term)}">🔊 朗读</button>
                <button class="btn btn-sm ${isSaved ? 'btn-success' : ''}" data-save-idx="${idx}">${isSaved ? '★ 已收藏' : '☆ 收藏'}</button>
              </div>
            </div>
            ${v.cet6_vs_native ? `
              <div class="compare-box">
                <div class="compare-col compare-cet6">📘 六级书面说法<br/><strong>${escapeHtml(v.cet6_vs_native.cet6)}</strong></div>
                <div class="compare-col compare-native">🇺🇸 美式日常表达<br/><strong>${escapeHtml(v.cet6_vs_native.native)}</strong></div>
              </div>` : ''}
            ${v.ted_quote ? `
              <div class="example-box ted-quote">
                <div class="muted" style="font-size:12px;">🎙️ TED 演讲原句</div>
                <div>${escapeHtml(v.ted_quote.en)}</div>
                <div class="muted" style="font-size:13px;">${escapeHtml(v.ted_quote.zh)}</div>
              </div>` : ''}
            ${v.daily_example ? `
              <div class="example-box">
                <div class="muted" style="font-size:12px;">☕ 生活场景迁移</div>
                <div>${escapeHtml(v.daily_example.en)}</div>
                <div class="muted" style="font-size:13px;">${escapeHtml(v.daily_example.zh)}</div>
              </div>` : ''}
            ${v.usage_note ? `<p class="muted" style="margin:8px 0 0;font-size:13px;">💡 ${escapeHtml(v.usage_note)}</p>` : ''}
          </div>`;
      })
      .join('');

    const reviewHtml = reviews.length
      ? `<div class="card">
          <h3>🔁 艾宾浩斯旧词复现（3/7天滚雪球复习）</h3>
          ${reviews
            .map(
              (r) => `
              <div style="padding:8px 0;border-bottom:1px dashed var(--border);">
                <strong>${escapeHtml(r.term)}</strong> <span class="badge badge-muted">Day ${r.from_day}</span>
                <div class="muted">${escapeHtml(r.zh)} — ${escapeHtml(r.quick_prompt)}</div>
              </div>`
            )
            .join('')}
        </div>`
      : `<div class="card">
          <h3>🔁 艾宾浩斯复现机制已启动</h3>
          <p class="muted" style="margin:0;">今天是第 1 天。从 Day 3 和 Day 7 起，这里会自动抽回前几天的核心高频词块，让你在地铁里零压力滚雪球记住。</p>
        </div>`;

    container.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0;">🧩 今日高频生活词块（${vocabList.length} 个）</h3>
            <span class="muted" style="font-size:13px;">从 TED 演讲提炼，重点打通「看得懂 → 生活中说得出」</span>
          </div>
          <button id="play-vocab-drill" class="btn btn-primary btn-sm">▶ 听词汇跟读音频</button>
        </div>
      </div>
      ${cardsHtml}
      ${reviewHtml}`;

    container.querySelector('#play-vocab-drill')?.addEventListener('click', () => audioApi.selectTrack('vocab_drill', true));
    container.querySelectorAll('[data-vocab-play]').forEach((b) =>
      b.addEventListener('click', () => audioApi.playCue('vocab_drill', Number(b.dataset.vocabPlay), b.dataset.speak))
    );
    container.querySelectorAll('[data-save-idx]').forEach((b) => {
      b.addEventListener('click', () => {
        const item = { ...vocabList[Number(b.dataset.saveIdx)], day: lesson.day };
        const saved = toggleSavedVocab(item);
        b.textContent = saved ? '★ 已收藏' : '☆ 收藏';
        b.classList.toggle('btn-success', saved);
      });
    });
  }

  function renderSpeaking(container, lesson, slug, audioApi) {
    const S = lesson.speaking || {};
    const doneNow = getCompletedDays().includes(slug);

    const dialogueHtml = (S.dialogue || [])
      .map(
        (d, idx) => `
        <div class="dialogue-line ${idx % 2 === 1 ? 'alt' : ''}">
          <div class="speaker-tag">${escapeHtml(d.speaker)} · 点击气泡听单句复读 🔊</div>
          <div class="bubble" data-dlg-play="${idx}">
            <div>${escapeHtml(d.en)}</div>
            <div class="muted dlg-zh hidden" style="margin-top:4px;font-size:13px;">${escapeHtml(d.zh)}</div>
          </div>
        </div>`
      )
      .join('');

    const exprHtml = (S.expressions || [])
      .map(
        (e) => `
        <div class="card">
          <div class="meta-row">
            <span class="badge badge-accent">${escapeHtml(e.function)}</span>
          </div>
          <div style="font-weight:700;font-size:16px;margin-bottom:8px;">${escapeHtml(e.pattern)}</div>
          <div class="compare-box">
            <div class="compare-col compare-cet6">😎 朋友随性 (Casual)<br/><strong>${escapeHtml(e.casual)}</strong></div>
            <div class="compare-col compare-native">🤝 礼貌得体 (Polite)<br/><strong>${escapeHtml(e.polite)}</strong></div>
          </div>
          <p class="muted" style="margin:6px 0 0;font-size:13.5px;">💡 ${escapeHtml(e.tip)}</p>
        </div>`
      )
      .join('');

    const fixesHtml = (S.chinglish_fixes || [])
      .map(
        (f) => `
        <div style="padding:10px 0;border-bottom:1px dashed var(--border);">
          <div class="upgrade-bad">❌ 常见翻译腔：${escapeHtml(f.chinglish)}</div>
          <div class="upgrade-good">✅ 美式地道说法：${escapeHtml(f.native)}</div>
          <div class="muted" style="font-size:13px;">${escapeHtml(f.why)}</div>
        </div>`
      )
      .join('');

    container.innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <div>
            <span class="badge badge-accent">生活场景对话迁移</span>
            <h3 style="margin:4px 0 0;">☕ ${escapeHtml(S.scenario_title || lesson.life_scene)}</h3>
          </div>
          <div style="display:flex;gap:6px;">
            <button id="play-dialogue-btn" class="btn btn-primary btn-sm">▶ 听对话音频</button>
            <button id="toggle-dlg-zh" class="btn btn-sm">显示中文</button>
          </div>
        </div>
        <p class="muted" style="margin:0 0 12px;">${escapeHtml(S.scenario_setup || '')}</p>
        ${dialogueHtml}
      </div>

      ${exprHtml}

      <div class="card">
        <h3>🔧 六级告别翻译腔（Chinglish → Native）</h3>
        ${fixesHtml}
      </div>

      <div class="card hero-card">
        <h3>🎤 地铁 2 分钟无声/轻声输出任务</h3>
        <p style="margin:0 0 12px;font-size:14.5px;">${escapeHtml(S.micro_task || '')}</p>
        <button id="complete-day-btn" class="btn ${doneNow ? 'btn-success' : 'btn-primary'}" style="width:100%;">
          ${doneNow ? '✅ 今日学习已打卡完成（点击取消）' : '✅ 打卡完成今日 25 分钟学习'}
        </button>
      </div>`;

    container.querySelector('#play-dialogue-btn')?.addEventListener('click', () => audioApi.selectTrack('dialogue', true));
    container.querySelectorAll('[data-dlg-play]').forEach((b) =>
      b.addEventListener('click', () => {
        container.querySelectorAll('.bubble.playing').forEach((el) => el.classList.remove('playing'));
        b.classList.add('playing');
        audioApi.playCue('dialogue', Number(b.dataset.dlgPlay));
      })
    );
    const dlgZhBtn = container.querySelector('#toggle-dlg-zh');
    dlgZhBtn?.addEventListener('click', () => {
      const els = container.querySelectorAll('.dlg-zh');
      const showing = els[0]?.classList.contains('hidden');
      els.forEach((el) => el.classList.toggle('hidden', !showing));
      dlgZhBtn.textContent = showing ? '隐藏中文' : '显示中文';
    });
    const doneBtn = container.querySelector('#complete-day-btn');
    doneBtn?.addEventListener('click', () => {
      const nowDone = toggleCompletedDay(slug);
      doneBtn.classList.toggle('btn-success', nowDone);
      doneBtn.classList.toggle('btn-primary', !nowDone);
      doneBtn.textContent = nowDone
        ? '✅ 今日学习已打卡完成（点击取消）'
        : '✅ 打卡完成今日 25 分钟学习';
    });
  }

  initTheme();
  const page = document.body.dataset.page;
  if (page === 'home') initHomePage();
  if (page === 'lesson') initLessonPage();
})();
