# Course sharing (.sgcourse files): the portable core, its unit tests and the zlib inflate it uses.
set(SIMGOLF_ZLIB_SRC
  third_party/zlib/adler32.c third_party/zlib/crc32.c third_party/zlib/inflate.c
  third_party/zlib/inftrees.c third_party/zlib/inffast.c third_party/zlib/zutil.c)
set_source_files_properties(${SIMGOLF_ZLIB_SRC} PROPERTIES COMPILE_OPTIONS "-w")
target_sources(golf PRIVATE src/share/sgcourse.c src/port/share_frosted.c src/port/share_files.c src/port/ui/ui_share.c ${SIMGOLF_ZLIB_SRC})
target_include_directories(golf PRIVATE third_party/zlib)
add_executable(sgcourse_tests ../tests/native/test_sgcourse.c src/share/sgcourse.c src/mods/json.c src/mods/semver.c ${SIMGOLF_ZLIB_SRC})
target_include_directories(sgcourse_tests PRIVATE src third_party/zlib)
target_compile_definitions(sgcourse_tests PRIVATE _CRT_SECURE_NO_WARNINGS)
