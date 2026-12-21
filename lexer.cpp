#include "lexer.hpp"
#include <cctype>
#include <stdexcept>
#include <unordered_map>

std::vector<Token> tokenize(const std::string& src) {
    static const std::unordered_map<std::string, TokenType> keywords = {
        {"inscribe", TokenType::Inscribe},     {"perchance", TokenType::Perchance},
        {"otherwise", TokenType::Otherwise},   {"perpetuate", TokenType::Perpetuate},
        {"proclaim", TokenType::Proclaim}};
    static const std::unordered_map<char, TokenType> symbols = {
        {'+', TokenType::Plus},   {'-', TokenType::Minus},   {'*', TokenType::Star},
        {'/', TokenType::Slash},  {'=', TokenType::Assign},  {'>', TokenType::Greater},
        {'<', TokenType::Less},   {'(', TokenType::LParen},  {')', TokenType::RParen},
        {'{', TokenType::LBrace}, {'}', TokenType::RBrace},  {';', TokenType::Semicolon}};

    auto isDigit = [](char c) { return std::isdigit(static_cast<unsigned char>(c)) != 0; };
    auto isWord = [](char c) { return std::isalnum(static_cast<unsigned char>(c)) || c == '_'; };

    std::vector<Token> out;
    int line = 1;
    size_t i = 0, n = src.size();
    auto fail = [&](const std::string& msg) {
        throw std::runtime_error("line " + std::to_string(line) + ": " + msg);
    };

    while (i < n) {
        char c = src[i];
        if (c == '\n') { ++line; ++i; }
        else if (std::isspace(static_cast<unsigned char>(c))) ++i;
        else if (src.compare(i, 2, "//") == 0) {
            while (i < n && src[i] != '\n') ++i;
        }
        else if (isDigit(c)) {
            size_t start = i;
            while (i < n && isDigit(src[i])) ++i;
            out.push_back({TokenType::Number, src.substr(start, i - start), line});
        }
        else if (isWord(c)) {
            size_t start = i;
            while (i < n && isWord(src[i])) ++i;
            std::string word = src.substr(start, i - start);
            auto it = keywords.find(word);
            out.push_back({it != keywords.end() ? it->second : TokenType::Identifier, word, line});
        }
        else if (c == '"') {
            size_t end = src.find_first_of("\"\n", i + 1);
            if (end == std::string::npos || src[end] != '"') fail("string band nahi hui");
            out.push_back({TokenType::String, src.substr(i + 1, end - i - 1), line});
            i = end + 1;
        }
        else if (src.compare(i, 2, "==") == 0) {
            out.push_back({TokenType::EqualEqual, "==", line});
            i += 2;
        }
        else {
            auto it = symbols.find(c);
            if (it == symbols.end()) fail(std::string("anjaan character '") + c + "'");
            out.push_back({it->second, std::string(1, c), line});
            ++i;
        }
    }
    out.push_back({TokenType::EndOfFile, "", line});
    return out;
}
