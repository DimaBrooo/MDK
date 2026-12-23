const form = document.querySelector('form');

if (form) {
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    document.getElementById('result').textContent = 'Спасибо! Сообщение отправлено.';
    form.reset();
  });
}

const stars = document.querySelectorAll('.star');
const ratingResult = document.getElementById('rating-result');

function paintRating(value) {
  stars.forEach(function (star) {
    star.classList.toggle('active', Number(star.dataset.value) <= value);
  });
  if (ratingResult && value > 0) {
    ratingResult.textContent = 'Ваша оценка: ' + value + ' из 5';
  }
}

const savedRating = Number(localStorage.getItem('movieRating'));
if (savedRating > 0) {
  paintRating(savedRating);
}

stars.forEach(function (star) {
  star.addEventListener('click', function () {
    const value = Number(star.dataset.value);
    localStorage.setItem('movieRating', value);
    paintRating(value);
  });
});
