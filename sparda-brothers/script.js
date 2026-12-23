/* Sons of Sparda — small progressive-enhancement layer.
   No dependencies. Everything degrades to a readable static page. */
(function () {
  'use strict';

  /* ── mobile navigation ─────────────────────────────────────────── */
  const nav = document.getElementById('siteNav');
  const navToggle = document.getElementById('navToggle');
  const navMenu = document.getElementById('navMenu');

  if (nav && navToggle && navMenu) {
    navToggle.addEventListener('click', function () {
      const open = nav.classList.toggle('is-open');
      navToggle.setAttribute('aria-expanded', String(open));
    });
    navMenu.addEventListener('click', function (event) {
      if (event.target.closest('a')) {
        nav.classList.remove('is-open');
        navToggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  /* ── reading progress ──────────────────────────────────────────── */
  const progressBar = document.getElementById('progressBar');
  if (progressBar) {
    const updateProgress = function () {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      progressBar.style.width = (ratio * 100).toFixed(2) + '%';
    };
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress);
    updateProgress();
  }

  /* ── scroll spy for the section nav ────────────────────────────── */
  const navLinks = navMenu ? Array.prototype.slice.call(navMenu.querySelectorAll('a[href^="#"]')) : [];
  if (navLinks.length && 'IntersectionObserver' in window) {
    const linkFor = {};
    navLinks.forEach(function (link) {
      linkFor[link.getAttribute('href').slice(1)] = link;
    });
    const spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        navLinks.forEach(function (link) { link.classList.remove('is-current'); });
        const active = linkFor[entry.target.id];
        if (active) active.classList.add('is-current');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });

    Object.keys(linkFor).forEach(function (id) {
      const section = document.getElementById(id);
      if (section) spy.observe(section);
    });
  }

  /* ── brother dossier tabs ──────────────────────────────────────── */
  const tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  if (tabs.length) {
    const select = function (tab) {
      tabs.forEach(function (other) {
        const selected = other === tab;
        other.classList.toggle('is-active', selected);
        other.setAttribute('aria-selected', String(selected));
        other.tabIndex = selected ? 0 : -1;
        const panel = document.getElementById(other.getAttribute('aria-controls'));
        if (panel) {
          panel.classList.toggle('is-active', selected);
          panel.hidden = !selected;
        }
      });
    };

    tabs.forEach(function (tab, index) {
      tab.addEventListener('click', function () { select(tab); });
      tab.addEventListener('keydown', function (event) {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const next = tabs[(index + step + tabs.length) % tabs.length];
        select(next);
        next.focus();
      });
    });
  }

  /* ── chip filters (timeline + arsenal) ─────────────────────────── */
  function initFilter(options) {
    const section = document.getElementById(options.section);
    if (!section) return;

    const chips = Array.prototype.slice.call(section.querySelectorAll('.chip'));
    const items = Array.prototype.slice.call(section.querySelectorAll(options.items));
    const counter = document.getElementById(options.counter);

    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        chips.forEach(function (other) {
          const active = other === chip;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });

        const filter = chip.getAttribute('data-filter');
        let visible = 0;
        items.forEach(function (item) {
          const owner = item.getAttribute('data-owner');
          const show = filter === 'all' || owner === filter || owner === 'both';
          item.hidden = !show;
          if (show) visible += 1;
        });

        if (counter) {
          counter.textContent = visible + ' ' + options.noun + ' shown';
        }
      });
    });
  }

  initFilter({
    section: 'timeline',
    items: '#timelineList .tl-item',
    counter: 'timelineCount',
    noun: 'moments'
  });

  initFilter({
    section: 'arsenal',
    items: '#arsenalList .weapon',
    counter: 'arsenalCount',
    noun: 'weapons'
  });

  /* ── quote carousel ────────────────────────────────────────────── */
  const carousel = document.getElementById('quoteCarousel');
  if (carousel) {
    const slides = Array.prototype.slice.call(carousel.querySelectorAll('.quote-slide'));
    const dots = document.getElementById('quoteDots');
    const prev = document.getElementById('quotePrev');
    const next = document.getElementById('quoteNext');
    let index = 0;

    if (dots) {
      slides.forEach(function () {
        dots.appendChild(document.createElement('span'));
      });
    }

    const render = function () {
      slides.forEach(function (slide, i) {
        slide.classList.toggle('is-active', i === index);
      });
      if (dots) {
        Array.prototype.forEach.call(dots.children, function (dot, i) {
          dot.classList.toggle('is-active', i === index);
        });
      }
    };

    const go = function (step) {
      index = (index + step + slides.length) % slides.length;
      render();
    };

    if (prev) prev.addEventListener('click', function () { go(-1); });
    if (next) next.addEventListener('click', function () { go(1); });
    carousel.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowLeft') go(-1);
      if (event.key === 'ArrowRight') go(1);
    });

    render();
  }

  /* ── reveal on scroll ──────────────────────────────────────────── */
  const revealables = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
  if (revealables.length) {
    if (!('IntersectionObserver' in window)) {
      revealables.forEach(function (element) { element.classList.add('is-visible'); });
    } else {
      const revealer = new IntersectionObserver(function (entries, observer) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });

      revealables.forEach(function (element) { revealer.observe(element); });
    }
  }
})();
