CXX := g++
CXXFLAGS := -std=c++17 -Wall -Wextra

.PHONY: all tests clean

all: spp.exe spp_gui.exe

spp.exe: lexer.cpp interp.cpp main.cpp lexer.hpp interp.hpp
	$(CXX) $(CXXFLAGS) -g lexer.cpp interp.cpp main.cpp -o spp.exe

spp_gui.exe: lexer.cpp interp.cpp gui_main.cpp lexer.hpp interp.hpp
	$(CXX) $(CXXFLAGS) -O2 lexer.cpp interp.cpp gui_main.cpp -o spp_gui.exe -mwindows -lcomctl32 -static-libgcc -static-libstdc++

tests: lexer_test.exe interp_test.exe

lexer_test.exe: lexer.cpp lexer_test.cpp lexer.hpp
	$(CXX) $(CXXFLAGS) -g lexer.cpp lexer_test.cpp -o lexer_test.exe

interp_test.exe: lexer.cpp interp.cpp interp_test.cpp lexer.hpp interp.hpp
	$(CXX) $(CXXFLAGS) -g lexer.cpp interp.cpp interp_test.cpp -o interp_test.exe

clean:
	@if exist spp.exe del /Q spp.exe
	@if exist spp_gui.exe del /Q spp_gui.exe
	@if exist lexer_test.exe del /Q lexer_test.exe
	@if exist interp_test.exe del /Q interp_test.exe
