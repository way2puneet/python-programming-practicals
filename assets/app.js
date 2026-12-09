/* Python Programming practical companion – page behaviour */
(function () {
  'use strict';
  // mobile menu
  var menu = document.querySelector('.menu'), nav = document.querySelector('.nav');
  if (menu) menu.addEventListener('click', function () {
    var o = nav.classList.toggle('open'); menu.setAttribute('aria-expanded', o);
  });

  // search (home page)
  var q = document.getElementById('q'), res = document.getElementById('results'), data = document.getElementById('search-data');
  if (q && data) {
    var items = JSON.parse(data.textContent);
    q.addEventListener('input', function () {
      var s = q.value.trim().toLowerCase();
      if (!s) { res.hidden = true; res.innerHTML = ''; return; }
      var words = s.split(/\s+/);
      var hits = items.filter(function (it) {
        var t = (it.k + ' ' + it.t + ' ' + it.c).toLowerCase();
        return words.every(function (w) { return t.indexOf(w) >= 0; });
      }).slice(0, 40);
      res.innerHTML = hits.length ? hits.map(function (it) {
        return '<li><a href="' + it.h + '"><b>' + esc(it.k) + '</b> ' + esc(it.t) + '<small>' + esc(it.c) + '</small></a></li>';
      }).join('') : '<li><a>No program found</a></li>';
      res.hidden = false;
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.search')) res.hidden = true; });
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // Python worker (shared by all programs on the page)
  var worker = null, seq = 0, pending = {};
  function getWorker() {
    if (!worker) {
      worker = new Worker('assets/py-worker.js');
      worker.onmessage = function (e) {
        var p = pending[e.data.id]; if (!p) return;
        if (e.data.status) { p.status(e.data.status); return; }
        delete pending[e.data.id]; p.done(e.data.out, e.data.error);
      };
      worker.onerror = function (e) {
        Object.keys(pending).forEach(function (k) { pending[k].done('Python could not be loaded. Check the internet connection and reload the page.', true); delete pending[k]; });
        worker = null;
      };
    }
    return worker;
  }
  var loadedOnce = false;
  function runPython(files, main, stdin, setup, onStatus) {
    return new Promise(function (resolve) {
      var id = ++seq;
      pending[id] = { done: function (out, err) { loadedOnce = true; resolve({ out: out, error: err }); }, status: onStatus };
      onStatus(loadedOnce ? 'Running…' : 'Loading Python (first run takes a few seconds)…');
      getWorker().postMessage({ id: id, files: files, main: main, stdin: stdin, setup: setup });
    });
  }
  window.__runPython = runPython; // used by the automated tests

  function colour(out) {
    var lines = esc(out).split('\n'), inTb = false;
    return lines.map(function (l) {
      if (/^Traceback \(most recent call last\)/.test(l) || /^  File "/.test(l)) inTb = true;
      var isErr = inTb;
      if (inTb && /^\S/.test(l) && !/^Traceback/.test(l)) inTb = false;
      return isErr ? '<span class="err">' + l + '</span>' : l;
    }).join('\n');
  }

  document.querySelectorAll('.codebox').forEach(function (box) {
    var tabs = box.querySelectorAll('.tab'), panes = box.querySelectorAll('pre.code'), srcs = box.querySelectorAll('textarea.src');
    var runner = box.querySelector('.runner'), editor = box.querySelector('.editor'), stdin = box.querySelector('.stdin');
    var term = box.querySelector('.term'), status = box.querySelector('.status');
    var stdinDef = box.querySelector('.stdin-default'), setupEl = box.querySelector('.setup');
    var active = 0, currentMain = null;
    function activate(i) {
      active = i;
      tabs.forEach(function (t, k) { t.classList.toggle('on', k === i); });
      panes.forEach(function (p, k) { p.hidden = k !== i; });
    }
    tabs.forEach(function (t, k) { t.addEventListener('click', function () { activate(k); }); });
    function srcOf(name) { for (var i = 0; i < srcs.length; i++) if (srcs[i].dataset.name === name) return srcs[i].value; return ''; }
    box.querySelector('.copy').addEventListener('click', function (e) {
      var txt = srcs[active].value, b = e.currentTarget;
      var ok = function () { b.textContent = 'Copied!'; setTimeout(function () { b.textContent = 'Copy'; }, 1500); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(ok, fallback); else fallback();
      function fallback() { var t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); ok(); } catch (x) {} t.remove(); }
    });
    box.querySelector('.dl').addEventListener('click', function () {
      var name = srcs[active].dataset.name.split('/').pop();
      var url = URL.createObjectURL(new Blob([srcs[active].value], { type: 'text/plain;charset=utf-8' }));
      var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });
    function go() {
      var files = {};
      srcs.forEach(function (s) { files[s.dataset.name] = s.value; });
      files[currentMain] = editor.value;
      var input = stdin.value === '' ? [] : stdin.value.replace(/\r/g, '').split('\n');
      if (input.length && input[input.length - 1] === '' && stdin.value.slice(-1) === '\n') input.pop();
      var btns = box.querySelectorAll('.run,.run2'); btns.forEach(function (b) { b.disabled = true; });
      term.textContent = '';
      return runPython(files, currentMain, input, setupEl ? setupEl.value : '', function (s) { status.textContent = s; })
        .then(function (r) {
          term.innerHTML = r.out ? colour(r.out) : '<span style="opacity:.6">(no output)</span>';
          status.textContent = r.error ? '' : 'Finished.';
          btns.forEach(function (b) { b.disabled = false; });
          box.dataset.last = r.out;
        });
    }
    box.querySelectorAll('.run').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.dataset.main;
        if (currentMain !== m) { currentMain = m; editor.value = srcOf(m); if (stdinDef && !stdin.dataset.touched) stdin.value = stdinDef.value; }
        runner.hidden = false;
        runner.querySelector('.rhead b').textContent = 'Try it yourself — ' + m;
        go();
      });
    });
    box.querySelector('.run2').addEventListener('click', go);
    box.querySelector('.reset').addEventListener('click', function () { editor.value = srcOf(currentMain); if (stdinDef) stdin.value = stdinDef.value; });
    box.querySelector('.addin').addEventListener('click', function () { box.querySelector('.inbox').hidden = false; stdin.focus(); });
    stdin.addEventListener('input', function () { stdin.dataset.touched = '1'; });
    editor.addEventListener('keydown', function (e) {
      if (e.key === 'Tab') { e.preventDefault(); var s = editor.selectionStart; editor.setRangeText('    ', s, editor.selectionEnd, 'end'); }
    });
  });
})();
