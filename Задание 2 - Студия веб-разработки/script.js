const menuButton = document.querySelector('.menu-btn');
const menu = document.getElementById('menu');

menuButton.setAttribute('aria-expanded', 'false');

menuButton.addEventListener('click', function () {
  const isOpen = menu.classList.toggle('open');
  menuButton.setAttribute('aria-expanded', isOpen);
});

menu.querySelectorAll('a').forEach(function (link) {
  link.addEventListener('click', function () {
    menu.classList.remove('open');
    menuButton.setAttribute('aria-expanded', 'false');
  });
});
