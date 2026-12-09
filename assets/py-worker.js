/* Runs Python programs with Pyodide inside a Web Worker (keeps the page responsive). */
const INDEX = 'https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';
importScripts(INDEX + 'pyodide.js');
const DRIVER = `
import sys, os, io, builtins, traceback, linecache, shutil, importlib
BASE = '/home/pyodide/run'
def _prep(files):
    os.chdir('/home/pyodide')
    shutil.rmtree(BASE, ignore_errors=True)
    os.makedirs(BASE)
    os.chdir(BASE)
    for name, src in files.items():
        p = os.path.join(BASE, name)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'w', encoding='utf-8') as f:
            f.write(src)
    for m, mod in list(sys.modules.items()):
        f = getattr(mod, '__file__', None) or ''
        if f.startswith(BASE) or (f and not f.startswith('/')):
            del sys.modules[m]
    if BASE not in sys.path:
        sys.path.insert(0, BASE)
    importlib.invalidate_caches()
    linecache.clearcache()

def _web_run(files, main, stdin, setup):
    files = dict(files)
    _prep(files)
    out = io.StringIO()
    if setup:
        exec(compile(setup, '_setup.py', 'exec'), {'__name__': '_setup'})
    feed = list(stdin)
    def _inp(prompt=''):
        out.write(str(prompt))
        if not feed:
            raise EOFError('EOF when reading a line')
        v = feed.pop(0)
        out.write(v + '\\n')
        return v
    old = (sys.stdout, sys.stderr, builtins.input)
    sys.stdout = sys.stderr = out
    builtins.input = _inp
    try:
        src = files[main]
        try:
            code = compile(src, main, 'exec')
        except SyntaxError as e:
            traceback.print_exception(type(e), e, None, file=out)
            return out.getvalue()
        g = {'__name__': '__main__', '__file__': main, '__builtins__': builtins}
        try:
            exec(code, g)
        except SystemExit as e:
            if e.code not in (None, 0):
                out.write(str(e.code) + '\\n')
        except BaseException as e:
            tb = e.__traceback__
            while tb is not None and tb.tb_frame.f_code.co_filename == '<exec>':
                tb = tb.tb_next
            traceback.print_exception(type(e), e, tb, file=out)
    finally:
        sys.stdout, sys.stderr, builtins.input = old
    return out.getvalue()
`;
const ready = (async () => {
  const py = await loadPyodide({ indexURL: INDEX });
  py.runPython(DRIVER);
  return py;
})();
self.onmessage = async (e) => {
  const { id, files, main, stdin, setup } = e.data;
  try {
    const py = await ready;
    self.postMessage({ id, status: 'Loading modules…' });
    await py.loadPackagesFromImports(Object.values(files).join('\n') + '\n' + (setup || ''));
    self.postMessage({ id, status: 'Running…' });
    const run = py.globals.get('_web_run');
    const out = run(py.toPy(files), main, py.toPy(stdin), setup || '');
    run.destroy();
    self.postMessage({ id, out });
  } catch (err) {
    self.postMessage({ id, out: 'Could not run the program: ' + (err && err.message ? err.message : err), error: true });
  }
};
