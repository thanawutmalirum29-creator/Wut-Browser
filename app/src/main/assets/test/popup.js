'use strict';
document.getElementById('marker').textContent = localStorage.getItem('wut-marker') || '(no marker)';
document.getElementById('close').onclick = () => window.close();
