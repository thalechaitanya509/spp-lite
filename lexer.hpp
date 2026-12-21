#pragma once
#include <string>
#include <vector>

enum class TokenType {
    Inscribe, Perchance, Otherwise, Perpetuate, Proclaim,
    Identifier, Number, String,
    Plus, Minus, Star, Slash, Assign, Greater, Less, EqualEqual,
    LParen, RParen, LBrace, RBrace, Semicolon,
    EndOfFile
};

struct Token { TokenType type; std::string text; int line; };

std::vector<Token> tokenize(const std::string& src);
