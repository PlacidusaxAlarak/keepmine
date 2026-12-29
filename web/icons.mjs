const shapes = {
  meter: '<path d="M4 4v16h17M8 16v-4m5 4V6m5 10V9"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3L7.5 14 3 9.6l6.2-.9z"/>',
  open: '<path d="M3 18V6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v2M3 18l2.4-6.1A1.5 1.5 0 0 1 6.8 11H22l-2.6 7.6A2 2 0 0 1 17.5 20H5a2 2 0 0 1-2-2Z"/>',
  terminal: '<path d="m5 6 6 6-6 6m8 0h7"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  out: '<path d="M6 18 18 6M6 6h12v12"/>',
  play: '<path d="m7 4 13 8-13 8Z"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  auto: '<path d="M12 3c1.3 5.8 3.2 7.7 9 9-5.8 1.3-7.7 3.2-9 9-1.3-5.8-3.2-7.7-9-9 5.8-1.3 7.7-3.2 9-9ZM5 3v4M3 5h4"/>',
  edit: '<path d="m15 5 4 4M4 20l4.6-1 11-11a2.8 2.8 0 1 0-4-4l-11 11z"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  compare: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 2v20M6 9h2m-2 3h2m-2 3h2"/>',
  file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h4"/>',
  reset: '<path d="M4 4v6h6M4 10a8.3 8.3 0 1 1 .6 6"/>',
  code: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>',
  undo: '<path d="m10 5-7 7 7 7M3 12h11a6 6 0 0 1 6 6v1"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  shield: '<path d="M12 2 4 5v6c0 5 3.4 8.2 8 11 4.6-2.8 8-6 8-11V5L12 2Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>',
  warn: '<path d="m10.5 4-8 14a1.6 1.6 0 0 0 1.5 2.4h16a1.6 1.6 0 0 0 1.5-2.4l-8-14a1.7 1.7 0 0 0-3 0Z"/><path d="M12 9v4m0 3.5v.1"/>',
  split: '<path d="m8 8-4 4 4 4m8-8 4 4-4 4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2.2c-1.2 1-2 1-2 2.8m0 3h.01"/>',
  history: '<path d="M3 9a9 9 0 1 1 1 8M3 4v5h5m4-2v6l4 2"/>',
  upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/>',
  language: '<path d="M3 5h12m-6-3v3m3 0c0 6-4 10-9 12m3-9c1 3 3 6 6 7m0 6 5-12 5 12m-8-4h6"/>'
}
function icon(name, size = 17) {
  return '<svg class="icon" width="' + size + '" height="' + size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + shapes[name] + '</svg>'
}
