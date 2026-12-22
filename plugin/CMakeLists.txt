# ECHOLALIA as a plugin: AU, VST3 and CLAP, around the engine in ../engine, with the website's own
# interface (../dist, from `npm run build`) inside. See docs/PLUGIN.md.
cmake_minimum_required(VERSION 3.22)

# One version for the website and the plugin: the one in package.json.
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/../package.json" PACKAGE_JSON)
string(JSON ECHOLALIA_VERSION GET "${PACKAGE_JSON}" version)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/../package.json")

if(APPLE)
    set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "" FORCE)
    # the oldest target that current Xcode builds for
    set(CMAKE_OSX_DEPLOYMENT_TARGET "12.0" CACHE STRING "" FORCE)
endif()
if(MSVC)
    # no Visual C++ redistributable to install
    set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>" CACHE STRING "" FORCE)
endif()

# C as well as C++: juce_graphics contains SheenBidi, which is a C library.
project(Echolalia VERSION ${ECHOLALIA_VERSION} LANGUAGES C CXX)

# A build for release must not leave copies in ~/Library that hide the installed plugins.
option(ECHOLALIA_COPY_PLUGIN_AFTER_BUILD "Copy the plugins to the user's plugin folders after building" ON)

option(ECHOLALIA_LTO "Optimise across files (slow to link)" ON)

# JUCE is not part of this repository: clone it to plugin/JUCE, or say where it is.
set(ECHOLALIA_JUCE "${CMAKE_CURRENT_SOURCE_DIR}/JUCE" CACHE PATH "JUCE 8.0.12")
if(NOT EXISTS "${ECHOLALIA_JUCE}/CMakeLists.txt")
    message(FATAL_ERROR "JUCE not found at ${ECHOLALIA_JUCE}. Clone it there:\n  git clone --depth 1 --branch 8.0.12 https://github.com/juce-framework/JUCE.git ${ECHOLALIA_JUCE}")
endif()
add_subdirectory("${ECHOLALIA_JUCE}" JUCE EXCLUDE_FROM_ALL)
add_subdirectory(../engine engine)

# ---------- the interface: the built website, zipped into the binary ----------
set(UI_DIST "${CMAKE_CURRENT_SOURCE_DIR}/../dist")
if(NOT EXISTS "${UI_DIST}/index.html")
    message(FATAL_ERROR "The interface has not been built: run `npm ci && npm run build` first.")
endif()
set(UI_ZIP "${CMAKE_CURRENT_BINARY_DIR}/ui.zip")
file(GLOB_RECURSE UI_FILES CONFIGURE_DEPENDS "${UI_DIST}/*")
add_custom_command(OUTPUT "${UI_ZIP}"
    COMMAND ${CMAKE_COMMAND} -E rm -f "${UI_ZIP}"
    COMMAND ${CMAKE_COMMAND} -E tar cf "${UI_ZIP}" --format=zip .
    WORKING_DIRECTORY "${UI_DIST}"
    DEPENDS ${UI_FILES}
    COMMENT "Packing the interface")
juce_add_binary_data(EcholaliaUi NAMESPACE EcholaliaUi HEADER_NAME EcholaliaUi.h SOURCES "${UI_ZIP}")
set_target_properties(EcholaliaUi PROPERTIES POSITION_INDEPENDENT_CODE ON)

# ---------- the plugin ----------
set(ECHOLALIA_FORMATS VST3 Standalone)
if(APPLE)
    list(PREPEND ECHOLALIA_FORMATS AU)
endif()

juce_add_plugin(Echolalia
    COMPANY_NAME                "AMFAS"
    COMPANY_WEBSITE             "https://github.com/clickysteve/echolalia"
    PRODUCT_NAME                "Echolalia"
    DESCRIPTION                 "A melodic syllable repeater: the end of a word becomes a cascade"
    BUNDLE_ID                   "com.amfas.echolalia"
    PLUGIN_MANUFACTURER_CODE    Amfs
    PLUGIN_CODE                 Echl
    FORMATS                     ${ECHOLALIA_FORMATS}
    IS_SYNTH                    FALSE
    IS_MIDI_EFFECT              FALSE
    # any note says "catch it"
    NEEDS_MIDI_INPUT            TRUE
    NEEDS_MIDI_OUTPUT           FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS TRUE
    # an ordinary insert: as a "music effect" Logic would not offer it on an audio track
    AU_MAIN_TYPE                kAudioUnitType_Effect
    VST3_CATEGORIES             Fx Delay "Pitch Shift"
    NEEDS_WEB_BROWSER           TRUE
    NEEDS_WEBVIEW2              TRUE
    MICROPHONE_PERMISSION_ENABLED TRUE
    MICROPHONE_PERMISSION_TEXT  "Echolalia repeats what it hears."
    COPY_PLUGIN_AFTER_BUILD     ${ECHOLALIA_COPY_PLUGIN_AFTER_BUILD}
)

target_sources(Echolalia PRIVATE Source/PluginProcessor.cpp Source/PluginEditor.cpp)
target_compile_features(Echolalia PRIVATE cxx_std_17)
target_compile_definitions(Echolalia PUBLIC
    JUCE_VST3_CAN_REPLACE_VST2=0
    JUCE_USE_CURL=0
    JUCE_WEB_BROWSER=1
    JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1)
target_link_libraries(Echolalia
    PRIVATE
        echolalia_engine
        EcholaliaUi
        juce::juce_audio_utils
        juce::juce_gui_extra
    PUBLIC
        juce::juce_recommended_config_flags
        $<$<BOOL:${ECHOLALIA_LTO}>:juce::juce_recommended_lto_flags>)

# ---------- CLAP ----------
set(CLAP_JUCE_EXTENSIONS_REF cacbc07d54a86f35c2c4430ab37cdb57b6b746da)
include(FetchContent)
FetchContent_Declare(clap-juce-extensions
    GIT_REPOSITORY https://github.com/free-audio/clap-juce-extensions.git
    GIT_TAG        ${CLAP_JUCE_EXTENSIONS_REF})
FetchContent_MakeAvailable(clap-juce-extensions)
clap_juce_extensions_plugin(TARGET Echolalia
    CLAP_ID "com.amfas.echolalia"
    CLAP_FEATURES audio-effect delay pitch-shifter)

# ---------- the processor without a host or a window ----------
option(ECHOLALIA_TESTS "Build the processor's tests" OFF)
if(ECHOLALIA_TESTS)
    enable_testing()
    # links the very code that the plugins link, JUCE included, so it must see it the same way
    add_executable(EcholaliaTests test/processor_test.cpp)
    set_target_properties(EcholaliaTests PROPERTIES CXX_STANDARD 17 RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/tests")
    target_include_directories(EcholaliaTests PRIVATE Source $<TARGET_PROPERTY:Echolalia,INCLUDE_DIRECTORIES>)
    target_compile_definitions(EcholaliaTests PRIVATE $<TARGET_PROPERTY:Echolalia,COMPILE_DEFINITIONS>)
    target_link_libraries(EcholaliaTests PRIVATE Echolalia echolalia_engine)
    add_test(NAME processor COMMAND EcholaliaTests)
endif()
