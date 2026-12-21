#include "lexer.hpp"
#include <cassert>
#include <iostream>
#include <stdexcept>
using T = TokenType;

static void expect(const std::string& src, std::vector<T> types) {
    auto t = tokenize(src);
    types.push_back(T::EndOfFile);
    assert(t.size() == types.size());
    for (size_t i = 0; i < t.size(); ++i) assert(t[i].type == types[i]);
}
static void expectError(const std::string& src) {
    try { tokenize(src); } catch (const std::runtime_error&) { return; }
    assert(false);
}

int main() {
    expect("", {});
    expect("inscribe x = 5;", {T::Inscribe, T::Identifier, T::Assign, T::Number, T::Semicolon});
    expect("perchance otherwise perpetuate proclaim proclaimed",
           {T::Perchance, T::Otherwise, T::Perpetuate, T::Proclaim, T::Identifier});
    expect("+-*/ > < == = (){}", {T::Plus, T::Minus, T::Star, T::Slash, T::Greater, T::Less,
           T::EqualEqual, T::Assign, T::LParen, T::RParen, T::LBrace, T::RBrace});
    expect("x // comment\ny", {T::Identifier, T::Identifier});
    assert(tokenize("\"bada hai\"")[0].text == "bada hai");
    assert(tokenize("a\n\nb")[1].line == 3);
    expectError("\"open");
    expectError("@");
    std::cout << "all tests passed\n";
}
