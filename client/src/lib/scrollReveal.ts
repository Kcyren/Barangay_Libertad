import { useEffect } from 'react';

const TARGETS = 'main .card, main .fee-card, main [data-reveal]';

/**
 * Cards fade and slide up the first time they scroll into view.
 * Content that loads later is picked up too. Nothing moves for people who
 * ask their device for less motion, and printing always shows everything.
 */
export function useScrollReveal(routeKey: string) {
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const io = new IntersectionObserver(
      (entries) => {
        let n = 0;
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const el = e.target as HTMLElement;
          io.unobserve(el);
          el.style.transitionDelay = `${Math.min(n++, 6) * 55}ms`;
          el.classList.add('rv-in');
          // Hand the element back to its normal hover effects once it has arrived.
          window.setTimeout(() => {
            el.classList.remove('rv', 'rv-in');
            el.style.transitionDelay = '';
          }, 900);
        }
      },
      { rootMargin: '0px 0px -40px 0px', threshold: 0.08 },
    );

    const scan = () => {
      document.querySelectorAll<HTMLElement>(TARGETS).forEach((el) => {
        if (el.dataset.rv) return;
        el.dataset.rv = '1';
        // A card inside a card moves with its parent.
        // Fee and service tiles still ripple in one by one inside their card.
        if (el.parentElement?.closest(el.classList.contains('fee-card') ? '[role="dialog"], [role="menu"]' : '.card, .fee-card, [role="dialog"], [role="menu"]')) return;
        // Only cards still below the screen wait for a scroll; what is already visible just shows.
        if (document.visibilityState !== 'visible' || el.getBoundingClientRect().top < window.innerHeight - 40) return;
        el.classList.add('rv');
        io.observe(el);
      });
    };
    scan();
    let raf = 0;
    const mo = new MutationObserver(() => {
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; scan(); });
    });
    const main = document.getElementById('main');
    if (main) mo.observe(main, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      mo.disconnect();
    };
  }, [routeKey]);
}
