#include "interp.hpp"
#include <cassert>
#include <iostream>
#include <stdexcept>

static std::string go(const std::string& s) { return run(*parse(tokenize(s))); }
static void bad(const std::string& s) {
    try { go(s); } catch (const std::runtime_error&) { return; }
    assert(false);
}

int main() {
    assert(go("proclaim 2 + 3 * 4;") == "14\n");
    assert(go("proclaim (2 + 3) * 4;") == "20\n");
    assert(go("proclaim 10 - 3 - 2; proclaim -5 + 1;") == "5\n-4\n");
    assert(go("inscribe x=5; inscribe s=0; perpetuate (x>0) { s=s+x; x=x-1; } proclaim s;") == "15\n");
    assert(go("perchance (1 == 2) { proclaim \"a\"; } otherwise { proclaim \"b\"; }") == "b\n");
    bad("proclaim y;");
    bad("y = 1;");
    bad("proclaim 1 / 0;");
    bad("proclaim 1");
    bad("perchance (1) { proclaim 1;");
    assert(toDot(*parse(tokenize("proclaim 1;"))).find("digraph") == 0);
    std::cout << "all tests passed\n";
}
