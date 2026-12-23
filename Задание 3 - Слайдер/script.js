const track = document.getElementById('track');
const slides = document.querySelectorAll('.slide');
const dotsBox = document.getElementById('dots');
const slider = document.getElementById('slider');
const counter = document.getElementById('counter');
const progress = document.getElementById('progress');
let index = 0;
let timer;
let touchStartX = null;

slides.forEach(function (_, i) {
  const dot = document.createElement('button');
  dot.className = 'dot';
  dot.type = 'button';
  dot.setAttribute('aria-label', 'Слайд ' + (i + 1));
  dot.addEventListener('click', function () {
    index = i;
    update();
    restart();
  });
  dotsBox.appendChild(dot);
});

const dots = document.querySelectorAll('.dot');

function update() {
  track.style.transform = 'translateX(-' + index * 100 + '%)';
  dots.forEach(function (dot, i) {
    dot.classList.toggle('active', i === index);
  });
  if (counter) {
    counter.textContent = (index + 1) + ' / ' + slides.length;
  }
  if (progress) {
    progress.style.width = ((index + 1) / slides.length * 100) + '%';
  }
}

function nextSlide() {
  index = (index + 1) % slides.length;
  update();
}

function prevSlide() {
  index = (index - 1 + slides.length) % slides.length;
  update();
}

function restart() {
  clearInterval(timer);
  timer = setInterval(nextSlide, 3000);
}

document.getElementById('next').addEventListener('click', function () {
  nextSlide();
  restart();
});

document.getElementById('prev').addEventListener('click', function () {
  prevSlide();
  restart();
});

document.addEventListener('keydown', function (event) {
  if (event.key === 'ArrowRight') {
    nextSlide();
    restart();
  }
  if (event.key === 'ArrowLeft') {
    prevSlide();
    restart();
  }
});

slider.addEventListener('mouseenter', function () {
  clearInterval(timer);
});

slider.addEventListener('mouseleave', restart);
slider.addEventListener('focusin', function () {
  clearInterval(timer);
});
slider.addEventListener('focusout', restart);

slider.addEventListener('touchstart', function (event) {
  touchStartX = event.changedTouches[0].clientX;
  clearInterval(timer);
}, { passive: true });

slider.addEventListener('touchend', function (event) {
  if (touchStartX === null) return;
  const diff = event.changedTouches[0].clientX - touchStartX;
  if (Math.abs(diff) > 40) {
    if (diff < 0) {
      nextSlide();
    } else {
      prevSlide();
    }
  }
  touchStartX = null;
  restart();
}, { passive: true });

update();
restart();
