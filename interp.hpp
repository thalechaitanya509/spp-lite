#pragma once
#include <memory>
#include <string>
#include <vector>
#include "lexer.hpp"

// AST ka ek node: kind batata hai kya hai, kids uske hisse hain
struct Node {
    std::string kind;  // program block inscribe assign perchance perpetuate proclaim num str var binop neg
    std::string text;  // naam, number ya operator
    int line;
    std::vector<std::unique_ptr<Node>> kids;
};
using NodePtr = std::unique_ptr<Node>;

NodePtr parse(const std::vector<Token>& tokens);
std::string run(const Node& program);    // proclaim ka output
std::string toDot(const Node& program);  // Graphviz
