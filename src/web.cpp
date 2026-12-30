// Liga o motor ao browser: ficheiros em memoria, texturas, eventos para a interface, som e o quadro.
#include "engine.h"
#include "audio.h"
#include "gfx.h"
#include <GLES3/gl3.h>
#include <atomic>
#include <deque>
#include <emscripten.h>
#include <emscripten/html5.h>
#include <pthread.h>
#include <malloc.h>
#include <unistd.h>
#include <unordered_map>
#define API extern "C" EMSCRIPTEN_KEEPALIVE

// ---------- ficheiros: o JavaScript copia-os para a memoria antes de arrancar ----------
struct File { uint8_t* p; size_t n; }; static std::unordered_map<std::string, File> files; static std::mutex fm;
API void webFile(const char* n, uint8_t* p, int len) { files[n] = {p, (size_t)len}; }
Bytes loadAsset(const std::string& n) { std::lock_guard<std::mutex> l(fm); auto i = files.find(n); if (i == files.end()) rtFail("recurso", n.c_str()); return Bytes(i->second.p, i->second.p + i->second.n); }
/** Depois de a ilha estar montada, os ficheiros grandes ja nao fazem falta. */
static void dropFiles() { std::lock_guard<std::mutex> l(fm); for (const char* n : {"data/island.z", "data/world.bin", "data/houses.bin", "data/detail.json", "data/far.bin", "data/joints.bin", "data/water.json", "data/stages.json", "data/buildings.json"}) { auto i = files.find(n); if (i != files.end()) { free(i->second.p); files.erase(i); } } }

// ---------- texturas ----------
EM_JS(int, webTexJs, (const char* n, int srgb, const char* text), { const im = Module.images[UTF8ToString(n)] || Module.drawLabel(UTF8ToString(text)); if (!im) return 0; const g = GLctx; g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL, g.NONE); g.texImage2D(g.TEXTURE_2D, 0, srgb ? g.SRGB8_ALPHA8 : g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, im); return 1; });
bool webTexture(const std::string& n, bool srgb) { std::string id = n; if (id.compare(0, 6, "label_") == 0) id[5] = ':'; return webTexJs(n.c_str(), srgb, engineLabel(id).c_str()) != 0; }
Image decodeImage(const std::string& n) { rtFail("imagem", n.c_str()); }

// ---------- eventos: guardam-se de qualquer thread e entregam-se no fim do quadro ----------
struct Ev { int t; std::string a, b; int x = 0, y = 0; std::vector<float> f, g; }; static std::deque<Ev> evs; static std::mutex em; static std::atomic<bool> talking{false}; static std::atomic<float> fadeV{0};
static void put(Ev&& e) { std::lock_guard<std::mutex> l(em); evs.push_back(std::move(e)); }
EM_JS(void, evJs, (int t, const char* a, const char* b, int x, int y), { Module.onEvent(t, UTF8ToString(a), UTF8ToString(b), x, y); });
EM_JS(void, flJs, (int w, const float* a, int n, const float* b, int m), { Module.onFloats(w, HEAPF32.slice(a >> 2, (a >> 2) + n), HEAPF32.slice(b >> 2, (b >> 2) + m)); });
enum { UI, SAY, QUIET, BUZZ, SAVE, LOG, DRIVE, FLOATS };
void platUi(const std::string& t, const std::string& j) { put({UI, t, j}); } void platSay(const std::string& t, const std::string& l, bool u) { talking = true; put({SAY, t, l, u}); }
bool platSpeaking() { return talking; } void platQuiet() { put({QUIET}); } void platBuzz(int ms, int a) { put({BUZZ, "", "", ms, a}); } void platSave(const std::string& s) { put({SAVE, s}); } void platLog(const std::string& s) { put({LOG, s}); }
void platDrive(bool on) { put({DRIVE, "", "", on}); } void platFade(float v) { fadeV = v; } void platFloats(int w, std::vector<float>&& a, std::vector<float>&& b) { put({FLOATS, "", "", w, 0, std::move(a), std::move(b)}); }
static void deliver() { std::deque<Ev> q; { std::lock_guard<std::mutex> l(em); q.swap(evs); } for (auto& e : q) if (e.t == FLOATS) flJs(e.x, e.f.data(), (int)e.f.size(), e.g.data(), (int)e.g.size()); else evJs(e.t, e.a.c_str(), e.b.c_str(), e.x, e.y); }

// ---------- som: uma thread enche um anel que o AudioWorklet le ----------
static const int RN = 8192; struct Ring { std::atomic<int> w, r; float d[RN]; }; static Ring ring; static float rateV = 48000;
static void* soundMain(void*) { audio.start(rateV); static float b[512]; for (;;) { int w = ring.w.load(), n = (w - ring.r.load()) & (RN - 1); if (n < (int)(rateV * .045f)) { audio.render(b, 256); for (int i = 0; i < 256; i++) ring.d[(w + i) & (RN - 1)] = b[i * 2]; ring.w.store((w + 256) & (RN - 1)); } else usleep(4000); } return nullptr; }
API Ring* webSound(float rate) { static bool on = false; if (!on) { on = true; rateV = rate; pthread_t t; pthread_create(&t, nullptr, soundMain, nullptr); } return &ring; }
API int webRing() { return RN; }

// ---------- arranque e quadro ----------
static int state = 0; static double last = 0, err = 0; static float buf[20];
API int webInit(const char* save) { EmscriptenWebGLContextAttributes a; emscripten_webgl_init_context_attributes(&a); a.majorVersion = 2; a.alpha = false; a.depth = false; a.stencil = false; a.antialias = false; a.preserveDrawingBuffer = false; a.powerPreference = EM_WEBGL_POWER_PREFERENCE_HIGH_PERFORMANCE; auto c = emscripten_webgl_create_context("#gl", &a); if (c <= 0) return 0; emscripten_webgl_make_context_current(c);
    try { engineBoot(save); engineGl(); } catch (std::exception& e) { platLog(std::string("ERRO ") + e.what()); deliver(); return 0; } platLog("GPU " + gfx.info); return 1; }
API void webConf(double period, float lo, float hi) { gfx.period = period; bool ch = gfx.lo != lo || gfx.hi != hi; gfx.lo = lo; gfx.hi = hi; if (ch) gfx.rescale(); }
/** Devolve -1 se falhou, 0 enquanto carrega e 1 quando ha jogo. */
API int webFrame(int w, int h) { if (state < 0) return state; if (w != gfx.W || h != gfx.H) engineSize(w, h);
    double t = nowMs(), dt = last ? t - last : gfx.period; last = t; double P = gfx.period * gfx.skip, n = std::max(1.0, std::round(dt / P)), q = n * P, use = dt; if (dt < 200 && std::fabs(dt + err - q) < P * .45) { err += dt - q; use = q; if (std::fabs(err) > P * .5) { use += err; err = 0; } } else err = 0; // tempo certinho com o ecra: sem tremer
    try { bool ok = engineFrame(use); if (ok && !state) { state = 1; dropFiles(); platUi("ready", "{}"); } } catch (std::exception& e) { state = -1; platLog(std::string("ERRO ") + e.what()); platUi("error", "{}"); }
    deliver(); return state; }
API int webSkip() { return gfx.skip; } API int webProgress() { return engineProgress(); } API float webFade() { return fadeV; }
API float* webHud() { buf[0] = -9; engineHud(buf); return buf; } API int webHudN() { float v[20]; return engineHud(v); }
API float* webMe() { engineMe(buf); return buf; } API void webPeers(const float* v, int n) { engineNet(v, n); }
API void webInput(float a, float b, float c, float d, float e) { float v[5] = {a, b, c, d, e}; engineInput(v); }
API void webCmd(const char* c, const char* j) { engineCmd(c, j); } API void webVolume(float v) { audio.vol = v; } API void webSpeaking(int on) { talking = on != 0; }
API float* webStats() { EngStat s = engineStat(); buf[0] = (float)s.fps; buf[1] = (float)s.cpu; buf[2] = s.scale; buf[3] = (float)s.draws; buf[4] = (float)s.tris; buf[5] = (float)s.left; return buf; }
API double webMem() { return (double)mallinfo().uordblks; }
int main() { return 0; }
