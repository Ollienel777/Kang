/* The email addresses in the Connect pop-up and under "Let's build" copy themselves
   when clicked, say so and ring the water under them. A mailto link does nothing for
   anyone who reads mail in a browser tab. Phones do have a mail app, so there they stay
   plain links, as they do if copying fails or the click asks for a new tab. */
(() => {
  if (!navigator.clipboard || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  function copies(link, pond) {
    const note = document.createElement('span');
    note.className = 'copied';
    note.setAttribute('role', 'status');
    link.after(note);
    link.title = 'Copy email address';
    let hide = 0;

    link.addEventListener('click', async e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      const box = link.getBoundingClientRect();
      // Enter clicks too, but from nowhere in particular.
      const x = e.detail ? e.clientX : box.left + box.width / 2, y = e.detail ? e.clientY : box.top + box.height / 2;
      try {
        await navigator.clipboard.writeText(link.textContent.trim());
      } catch {
        location.href = link.href;
        return;
      }
      window.koi?.ponds.get(pond)?.ring(x, y);
      note.textContent = 'Copied';
      note.classList.add('is-shown');
      clearTimeout(hide);
      hide = setTimeout(() => {
        note.classList.remove('is-shown');
        hide = setTimeout(() => { note.textContent = ''; }, 300);  // once it has faded
      }, 1800);
    });
  }

  for (const place of document.querySelectorAll('#contact-modal, .col-end')) {
    const link = place.querySelector('a[href^="mailto:"]');
    if (link) copies(link, place.querySelector('canvas[data-pond]'));
  }
})();
