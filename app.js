/**
 * Official Band Website & EPK Interactive Controller
 * - Drives 96-bar real waveform player for "More Than This"
 * - Manages live Band Profile customization (persisted in localStorage)
 * - Powers Street Team signup preview + CSV export + 1-click EPK press copy
 */

(() => {
  // Real 96-bar peak envelope measured from More Than This_MASTERED_midwest_emo (1).wav (3:57 / 236.74s)
  const RAW_WAVEFORM_PEAKS = [
    0.423, 0.791, 0.867, 0.749, 0.774, 0.763, 0.783, 0.790, 0.738, 0.806, 0.670, 0.728,
    0.769, 0.765, 0.650, 0.745, 0.841, 0.742, 0.744, 0.709, 0.737, 0.805, 0.752, 0.764,
    0.911, 0.716, 0.720, 0.746, 0.686, 0.805, 0.752, 0.792, 0.721, 0.761, 0.746, 0.772,
    0.814, 0.689, 0.730, 0.698, 0.725, 0.731, 0.731, 0.750, 0.713, 0.733, 0.753, 0.762,
    0.740, 0.706, 0.772, 0.752, 0.747, 0.683, 0.875, 0.750, 0.765, 0.764, 0.776, 0.826,
    0.770, 0.708, 0.695, 0.622, 0.866, 0.829, 0.785, 0.735, 0.744, 0.724, 0.716, 0.793,
    0.737, 0.767, 0.707, 0.784, 0.736, 0.716, 0.743, 0.779, 0.726, 0.761, 0.714, 0.715,
    0.718, 0.774, 0.731, 0.777, 0.743, 0.758, 0.771, 0.722, 0.597, 0.352, 0.208, 0.054
  ];

  const DEFAULT_DURATION = 236.74;
  const STORAGE_KEY_PROFILE = "band_epk_profile_v5";
  const STORAGE_KEY_SIGNUPS = "band_epk_signups_v1";

  const defaultProfile = {
    bandName: "Room for Growth",
    hometown: "Orlando, FL",
    contactEmail: "roomforgrowthband@gmail.com",
    ffo: "Blink-182, Green Day, Car Seat Headrest, Cage the Elephant, The Front Bottoms, The Who",
    tagline:
      "Three minutes and fifty-six seconds of power-chord urgency, double-time drums, and wide-open hooks about refusing to settle for the quiet version of your life.",
    bioParagraph1:
      "Room for Growth collides classic power-chord punch and late-90s pop-punk drive with the anxious, deadpan storytelling of modern indie rock.",
    bioParagraph2:
      '"More Than This" is our first single — recorded DIY and kept raw on purpose. With more tracks already in the works, we\'re just getting started.',
    instagramUrl: "",
    tiktokUrl: "",
    youtubeUrl: "",
    bandcampUrl: "https://roomforgrowth.bandcamp.com/track/more-than-this",
    spotifyUrl: "",
    appleUrl: ""
  };

  let profile = loadProfile();

  function loadProfile() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROFILE);
      return saved ? { ...defaultProfile, ...JSON.parse(saved) } : { ...defaultProfile };
    } catch {
      return { ...defaultProfile };
    }
  }

  function saveProfile() {
    try {
      localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(profile));
    } catch {
      // Ignore storage quota errors in restricted frames
    }
  }

  // Toast helper
  const toastEl = document.getElementById("site-toast");
  let toastTimer = null;
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 2800);
  }

  // Bind profile values into DOM
  function renderProfile() {
    document.querySelectorAll("[data-bind]").forEach((el) => {
      const key = el.getAttribute("data-bind");
      if (profile[key] !== undefined && profile[key] !== "") {
        el.textContent = profile[key];
      }
    });

    // Update page title dynamically
    const cleanBand =
      profile.bandName && profile.bandName !== "YOUR BAND NAME"
        ? profile.bandName
        : "Room for Growth";
    document.title = `${cleanBand} — "More Than This" Debut Single & EPK`;

    // Update dynamic curator pitch
    const pitchEl = document.getElementById("curator-pitch-text");
    if (pitchEl) {
      const artistLabel =
        profile.bandName && profile.bandName !== "YOUR BAND NAME"
          ? profile.bandName
          : "Room for Growth";
      pitchEl.textContent = `For fans of ${profile.ffo}: ${artistLabel}'s debut single "More Than This" pairs 184 BPM pop-punk drive with raw garage-rock punch and conversational hooks, building to an anthemic 2:32 final chorus climax.`;
    }

    // Bind social/platform links
    document.querySelectorAll("[data-link]").forEach((linkEl) => {
      const key = linkEl.getAttribute("data-link");
      const url = (profile[key] || "").trim();
      if (url) {
        linkEl.setAttribute("href", url);
        linkEl.setAttribute("target", "_blank");
        linkEl.setAttribute("rel", "noopener noreferrer");
      } else {
        linkEl.setAttribute("href", "#mailing-list");
        linkEl.removeAttribute("target");
      }
    });
  }

  // =========================================================================
  // Audio Player & 96-Bar Contrast-Stretched Waveform Scrubber
  // =========================================================================
  const audio = document.getElementById("single-audio");
  const playBtn = document.getElementById("play-pause-btn");
  const playIconSvg = document.getElementById("play-icon-svg");
  const timecodeEl = document.getElementById("player-timecode");
  const wfWrap = document.getElementById("waveform-scrubber");
  const wfTooltip = document.getElementById("waveform-tooltip");
  const muteBtn = document.getElementById("mute-toggle-btn");

  const PLAY_PATH =
    '<path d="M8 5.14v13.72a1 1 0 0 0 1.53.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14z" />';
  const PAUSE_PATH =
    '<path d="M6 5h4v14H6zm8 0h4v14h-4z" />';

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  // Build 96 visual bars expanding dynamic nuances between 0.70 and 0.971
  const barEls = [];
  if (wfWrap) {
    RAW_WAVEFORM_PEAKS.forEach((peak, idx) => {
      const bar = document.createElement("div");
      bar.className = "wf-bar";
      // Contrast-stretch loud rock master envelope so chorus swells & 1:34 / 2:33 dips pop visually
      let norm;
      if (peak < 0.7) {
        norm = 0.16 + (peak / 0.7) * 0.34;
      } else {
        norm = 0.5 + Math.pow((peak - 0.7) / 0.275, 1.35) * 0.5;
      }
      const heightPct = Math.max(16, Math.min(100, Math.round(norm * 100)));
      bar.style.height = `${heightPct}%`;
      bar.dataset.index = String(idx);
      wfWrap.appendChild(bar);
      barEls.push(bar);
    });
  }

  function getTrackDuration() {
    if (
      audio &&
      Number.isFinite(audio.duration) &&
      audio.duration > 0 &&
      Math.abs(audio.duration - DEFAULT_DURATION) <= 2
    ) {
      return audio.duration;
    }
    return DEFAULT_DURATION;
  }

  function updateWaveformProgress() {
    if (!audio) return;
    const dur = getTrackDuration();
    const cur = audio.currentTime || 0;
    const ratio = Math.max(0, Math.min(1, cur / dur));
    const activeBars = Math.floor(ratio * barEls.length);

    barEls.forEach((b, i) => {
      b.classList.toggle("is-played", i < activeBars);
    });

    if (timecodeEl) {
      timecodeEl.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
    }
    if (wfWrap) {
      wfWrap.setAttribute("aria-valuenow", String(Math.round(cur)));
    }
  }

  function syncPlayStateUI(playing) {
    document.body.classList.toggle("is-playing", playing);
    if (playIconSvg) {
      playIconSvg.innerHTML = playing ? PAUSE_PATH : PLAY_PATH;
    }
    if (playBtn) {
      playBtn.setAttribute(
        "aria-label",
        playing ? "Pause More Than This" : "Play More Than This"
      );
    }
  }

  if (playBtn && audio) {
    playBtn.addEventListener("click", async () => {
      if (audio.paused) {
        try {
          await audio.play();
          syncPlayStateUI(true);
        } catch (err) {
          showToast("Unable to start audio playback: " + err.message);
        }
      } else {
        audio.pause();
        syncPlayStateUI(false);
      }
    });

    audio.addEventListener("timeupdate", updateWaveformProgress);
    audio.addEventListener("loadedmetadata", updateWaveformProgress);
    audio.addEventListener("play", () => syncPlayStateUI(true));
    audio.addEventListener("pause", () => syncPlayStateUI(false));
    audio.addEventListener("ended", () => {
      syncPlayStateUI(false);
      updateWaveformProgress();
    });
  }

  // Interactive waveform hover + click-to-seek
  if (wfWrap && audio) {
    const computeRatioFromEvent = (clientX) => {
      const rect = wfWrap.getBoundingClientRect();
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    wfWrap.addEventListener("mousemove", (e) => {
      const ratio = computeRatioFromEvent(e.clientX);
      const hoverIdx = Math.floor(ratio * barEls.length);
      barEls.forEach((b, i) => b.classList.toggle("is-hovered", i === hoverIdx));
      if (wfTooltip) {
        wfTooltip.style.left = `${ratio * 100}%`;
        wfTooltip.textContent = formatTime(ratio * getTrackDuration());
      }
    });

    wfWrap.addEventListener("mouseleave", () => {
      barEls.forEach((b) => b.classList.remove("is-hovered"));
    });

    wfWrap.addEventListener("click", async (e) => {
      const ratio = computeRatioFromEvent(e.clientX);
      audio.currentTime = ratio * getTrackDuration();
      updateWaveformProgress();
      if (audio.paused) {
        try {
          await audio.play();
        } catch {
          // User can still press play
        }
      }
    });
  }

  // Section cue buttons (0:00, 0:44, 1:34, 2:48)
  document.querySelectorAll("[data-seek]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!audio) return;
      const targetSec = Number(btn.getAttribute("data-seek") || 0);
      audio.currentTime = targetSec;
      updateWaveformProgress();
      if (audio.paused) {
        try {
          await audio.play();
        } catch {
          // Ignore autoplay restriction if any
        }
      }
    });
  });

  if (muteBtn && audio) {
    muteBtn.addEventListener("click", () => {
      audio.muted = !audio.muted;
      muteBtn.textContent = audio.muted ? "Sound: Muted" : "Sound: On";
    });
  }

  // Prompt helpful message if a streaming link isn't configured yet
  document.querySelectorAll("[data-link]").forEach((linkEl) => {
    linkEl.addEventListener("click", (e) => {
      const key = linkEl.getAttribute("data-link");
      if (!(profile[key] || "").trim()) {
        showToast("Tip: Add your live link in 'Customize Band Info' once distributed — scrolled to Street Team signup!");
      }
    });
  });

  // =========================================================================
  // Street Team Mailing List Capture
  // =========================================================================
  const signupForm = document.getElementById("mailing-signup-form");
  const emailInput = document.getElementById("fan-email-input");
  const cityInput = document.getElementById("fan-city-input");
  const feedbackEl = document.getElementById("signup-feedback");

  function loadSignups() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_SIGNUPS) || "[]");
    } catch {
      return [];
    }
  }

  if (signupForm) {
    signupForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = (emailInput.value || "").trim();
      const city = (cityInput.value || "").trim();

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        feedbackEl.textContent = "Please enter a valid email address.";
        return;
      }

      const list = loadSignups();
      list.push({
        email,
        city: city || "Unspecified",
        joinedAt: new Date().toISOString()
      });

      try {
        localStorage.setItem(STORAGE_KEY_SIGNUPS, JSON.stringify(list));
      } catch {
        // Ignore quota limits
      }

      emailInput.value = "";
      cityInput.value = "";
      feedbackEl.textContent = `You're in (#${list.length} on the street team). Watch your inbox for early bounces.`;
      showToast("Added to Street Team list!");
    });
  }

  // =========================================================================
  // EPK 1-Click Copy & Print Actions
  // =========================================================================
  const copyPitchBtn = document.getElementById("copy-pitch-btn");
  const copyBioBtn = document.getElementById("copy-bio-btn");
  const printEpkBtn = document.getElementById("print-epk-btn");

  if (copyPitchBtn) {
    copyPitchBtn.addEventListener("click", async () => {
      const pitchText = document.getElementById("curator-pitch-text")?.textContent?.trim() || "";
      try {
        await navigator.clipboard.writeText(pitchText);
        showToast("Copied elevator pitch to clipboard!");
      } catch {
        showToast("Pitch ready to select & copy.");
      }
    });
  }

  if (copyBioBtn) {
    copyBioBtn.addEventListener("click", async () => {
      const fullBio = `${profile.bandName} (${profile.hometown})\n\n${profile.bioParagraph1}\n\n${profile.bioParagraph2}\n\nFFO: ${profile.ffo}\nContact: ${profile.contactEmail}`;
      try {
        await navigator.clipboard.writeText(fullBio);
        showToast("Copied full press bio to clipboard!");
      } catch {
        showToast("Bio ready to copy.");
      }
    });
  }

  if (printEpkBtn) {
    printEpkBtn.addEventListener("click", () => window.print());
  }

  // =========================================================================
  // Slide-Over Band Profile Customizer & Clean Fan Mode
  // =========================================================================
  const drawer = document.getElementById("customizer-drawer");
  const backdrop = document.getElementById("drawer-backdrop");
  const openDrawerBtn = document.getElementById("toggle-customizer-btn");
  const closeDrawerBtn = document.getElementById("close-customizer-btn");
  const saveDrawerBtn = document.getElementById("save-customizer-btn");
  const exportSignupsBtn = document.getElementById("export-signups-btn");
  const fanViewBtn = document.getElementById("toggle-fan-view-btn");
  const exitFanViewBtn = document.getElementById("exit-fan-view-btn");

  const editableKeys = [
    "bandName",
    "hometown",
    "contactEmail",
    "ffo",
    "tagline",
    "bioParagraph1",
    "instagramUrl",
    "tiktokUrl",
    "bandcampUrl",
    "spotifyUrl"
  ];

  function populateDrawerInputs() {
    editableKeys.forEach((k) => {
      const input = document.getElementById(`cfg-${k}`);
      if (input) {
        input.value = profile[k] === "YOUR BAND NAME" && k === "bandName" ? "" : profile[k] || "";
      }
    });
  }

  function setDrawerOpen(open) {
    drawer?.classList.toggle("is-open", open);
    backdrop?.classList.toggle("is-open", open);
    if (open) populateDrawerInputs();
  }

  openDrawerBtn?.addEventListener("click", () => setDrawerOpen(true));
  closeDrawerBtn?.addEventListener("click", () => setDrawerOpen(false));
  backdrop?.addEventListener("click", () => setDrawerOpen(false));

  // Live update as user types inside drawer
  editableKeys.forEach((k) => {
    const input = document.getElementById(`cfg-${k}`);
    input?.addEventListener("input", () => {
      const val = input.value.trim();
      profile[k] = val || (k === "bandName" ? "YOUR BAND NAME" : defaultProfile[k] || "");
      renderProfile();
    });
  });

  // 1-Click Name Audition chips
  document.querySelectorAll("[data-try-name]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const candidate = chip.getAttribute("data-try-name") || "";
      const nameInput = document.getElementById("cfg-bandName");
      if (nameInput) nameInput.value = candidate;
      profile.bandName = candidate;
      renderProfile();
      showToast(`Auditioning "${candidate}" on sleeve & EPK`);
    });
  });

  saveDrawerBtn?.addEventListener("click", () => {
    saveProfile();
    setDrawerOpen(false);
    showToast("Saved band profile!");
  });

  exportSignupsBtn?.addEventListener("click", () => {
    const rows = loadSignups();
    if (!rows.length) {
      showToast("No test signups recorded yet — try the Street Team form!");
      return;
    }
    const csv = [
      "email,city,joined_at",
      ...rows.map((r) => `"${r.email.replace(/"/g, '""')}","${r.city.replace(/"/g, '""')}","${r.joinedAt}"`)
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "street-team-signups.csv";
    a.click();
    URL.revokeObjectURL(url);
  });

  fanViewBtn?.addEventListener("click", () => {
    document.body.classList.add("clean-fan-mode");
    showToast("Viewing clean public Fan View");
  });

  exitFanViewBtn?.addEventListener("click", () => {
    document.body.classList.remove("clean-fan-mode");
  });

  // Default to clean public Fan View when hosted live (unless ?setup=1 is passed)
  const isLocalHost = ["localhost", "127.0.0.1", ""].includes(window.location.hostname);
  const wantsSetup = new URLSearchParams(window.location.search).has("setup");
  if (!isLocalHost && !wantsSetup) {
    document.body.classList.add("clean-fan-mode");
    if (exitFanViewBtn) exitFanViewBtn.style.display = "none";
  }

  // Initial render
  renderProfile();
  updateWaveformProgress();
})();
