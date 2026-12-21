#include <fstream>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include "interp.hpp"

int main(int argc, char** argv) {
    if (argc < 2) { std::cerr << "use: spp file.spl [--dot]\n"; return 1; }
    std::ifstream file(argv[1]);
    if (!file) { std::cerr << "file nahi khuli: " << argv[1] << "\n"; return 1; }
    std::stringstream src;
    src << file.rdbuf();
    try {
        auto program = parse(tokenize(src.str()));
        bool dot = argc > 2 && std::string(argv[2]) == "--dot";
        std::cout << (dot ? toDot(*program) : run(*program));
    } catch (const std::runtime_error& e) {
        std::cerr << e.what() << "\n";
        return 1;
    }
}
