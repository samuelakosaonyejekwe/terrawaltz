/* Runs before first paint (loaded without defer) so light-theme users never see a dark flash. */
(function () {
  'use strict';
  var t = null;
  try { t = JSON.parse(localStorage.getItem('tw.theme')); } catch (e) { /* storage blocked */ }
  if (t !== 'light' && t !== 'dark') t = window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = t === 'dark' ? '#120c2c' : '#ffffff';
})();
