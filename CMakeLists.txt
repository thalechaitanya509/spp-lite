cmake_minimum_required(VERSION 3.16)
project(spp_lite LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(spp_core STATIC
    lexer.cpp
    interp.cpp
)
target_include_directories(spp_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
if(MSVC)
    target_compile_options(spp_core PRIVATE /W4)
else()
    target_compile_options(spp_core PRIVATE -Wall -Wextra)
endif()

add_executable(spp
    main.cpp
)
target_link_libraries(spp PRIVATE spp_core)

if(WIN32)
    add_executable(spp_gui WIN32
        gui_main.cpp
    )
    target_link_libraries(spp_gui PRIVATE spp_core comctl32)
    if(MINGW)
        target_link_options(spp_gui PRIVATE -static-libgcc -static-libstdc++)
    endif()
endif()

enable_testing()

add_executable(lexer_test
    lexer_test.cpp
)
target_link_libraries(lexer_test PRIVATE spp_core)
add_test(NAME lexer_test COMMAND lexer_test)

add_executable(interp_test
    interp_test.cpp
)
target_link_libraries(interp_test PRIVATE spp_core)
add_test(NAME interp_test COMMAND interp_test)
