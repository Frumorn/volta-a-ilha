#!/usr/bin/env bash
# Compila o motor para WebAssembly e prepara os ficheiros do site em web/public.
# Precisa do Emscripten (emcc) 4.0 ou mais recente, Node e Python 3 com fonttools e brotli.
set -e; cd "$(dirname "$0")"; CPP=../app/src/main/cpp; O=build; mkdir -p $O public/app
F="-std=c++20 -w -pthread -fwasm-exceptions -O2 -DNDEBUG -mnontrapping-fptoint -msimd128 -ffunction-sections -fdata-sections -fno-math-errno -fsigned-char -ffp-contract=off -sUSE_ZLIB=1 -I$CPP"
if [ "$1" != "assets" ]; then
  for f in $CPP/{rt,host,roads,audio,gfx,engine,game}.cpp src/web.cpp; do o=$O/$(basename $f .cpp).o; if [ ! -f $o ] || [ $f -nt $o ]; then echo "a compilar $f"; em++ $F -c $f -o $o; fi; done
  em++ $F $O/*.o -o $O/volta.js -sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sMODULARIZE=1 -sEXPORT_NAME=Volta -sENVIRONMENT=web,worker -sPTHREAD_POOL_SIZE=2 -sSTACK_SIZE=16777216 \
    -sINITIAL_MEMORY=${MEM:-512MB} -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1536MB -sMALLOC=${MALLOC:-dlmalloc} -sFILESYSTEM=0 -sEXIT_RUNTIME=0 -Wno-pthreads-mem-growth \
    -sEXPORTED_RUNTIME_METHODS=stringToNewUTF8,HEAPU8,HEAPF32,HEAP32,wasmMemory -sEXPORTED_FUNCTIONS=_main,_malloc,_free
fi
${PYTHON:-python3} pack.py
