/* Single source of the app version and release notes — read by the page and the service worker. */
(function (g) {
  'use strict';
  g.TW_RELEASE = {
    version: '1.2.2',
    date: '2026-12-03',
    notes: [
      'Now licensed under CPAL-1.0: reuse is welcome, with visible credit to the author',
      'Faster start-up: the app shell now opens straight from the device, online or offline',
      'Smaller offline storage: saved data is capped and cleaned automatically, and places you save for offline are kept',
      'New-pass alerts count real acquisitions and no longer miss passes that NASA publishes late',
      'Calendar files work in every calendar app, including place names with special characters',
      'Event Radar keeps your selection while coverage checks run, and shows how old saved data is',
      'Light theme applies instantly, with matching browser colours'
    ]
  };
})(typeof self !== 'undefined' ? self : this);
