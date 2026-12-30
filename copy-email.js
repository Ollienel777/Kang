/* The email address in the Connect pop-up copies itself when clicked, says so beside
   its label and rings the water under it. A mailto link does nothing for anyone who
   reads mail in a browser tab. Phones do have a mail app, so there it stays a plain
   link, as it does if copying fails or the click asks for a new tab. */
(() => {
  const link = document.querySelector('#contact-modal a[href^="mailto:"]');
  if (!link || !navigator.clipboard || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const note = document.createElement('span');
  note.className = 'contact-copied';
  note.setAttribute('role', 'status');
  link.closest('li').querySelector('.contact-label').after(note);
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
    window.koi?.ponds.get(document.querySelector('#contact-modal canvas'))?.ring(x, y);
    note.textContent = 'Copied';
    note.classList.add('is-shown');
    clearTimeout(hide);
    hide = setTimeout(() => {
      note.classList.remove('is-shown');
      hide = setTimeout(() => { note.textContent = ''; }, 300);  // once it has faded
    }, 1800);
  });
})();
