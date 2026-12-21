#include "interp.hpp"
#include <stdexcept>
#include <unordered_map>

namespace {
[[noreturn]] void fail(int line, const std::string& msg) {
    throw std::runtime_error("line " + std::to_string(line) + ": " + msg);
}

// ---------- Parser (recursive descent) ----------
struct Parser {
    const std::vector<Token>& t;
    size_t i = 0;
    const Token& peek() const { return t[i]; }
    bool match(TokenType type) {
        if (peek().type != type) return false;
        ++i;
        return true;
    }
    const Token& expect(TokenType type, const std::string& what) {
        if (peek().type != type) fail(peek().line, what + " chahiye tha");
        return t[i++];
    }
    static NodePtr make(const std::string& kind, const std::string& text, int line) {
        auto n = std::make_unique<Node>();
        n->kind = kind; n->text = text; n->line = line;
        return n;
    }

    NodePtr statement() {
        const Token& tk = peek();
        if (match(TokenType::Inscribe)) {
            auto n = make("inscribe", expect(TokenType::Identifier, "naam").text, tk.line);
            expect(TokenType::Assign, "'='");
            n->kids.push_back(expr());
            expect(TokenType::Semicolon, "';'");
            return n;
        }
        if (match(TokenType::Identifier)) {
            auto n = make("assign", tk.text, tk.line);
            expect(TokenType::Assign, "'='");
            n->kids.push_back(expr());
            expect(TokenType::Semicolon, "';'");
            return n;
        }
        if (match(TokenType::Proclaim)) {
            auto n = make("proclaim", "", tk.line);
            if (peek().type == TokenType::String) {
                n->kids.push_back(make("str", peek().text, tk.line));
                ++i;
            } else n->kids.push_back(expr());
            expect(TokenType::Semicolon, "';'");
            return n;
        }
        bool isIf = match(TokenType::Perchance);
        if (isIf || match(TokenType::Perpetuate)) {
            auto n = make(isIf ? "perchance" : "perpetuate", "", tk.line);
            expect(TokenType::LParen, "'('");
            n->kids.push_back(expr());
            expect(TokenType::RParen, "')'");
            n->kids.push_back(block());
            if (isIf && match(TokenType::Otherwise)) n->kids.push_back(block());
            return n;
        }
        fail(tk.line, "statement samajh nahi aaya: '" + tk.text + "'");
    }
    NodePtr block() {
        auto n = make("block", "", expect(TokenType::LBrace, "'{'").line);
        while (peek().type != TokenType::RBrace && peek().type != TokenType::EndOfFile)
            n->kids.push_back(statement());
        expect(TokenType::RBrace, "'}'");
        return n;
    }

    // precedence: neeche wala level pehle solve hota hai
    static int level(TokenType type) {
        switch (type) {
            case TokenType::EqualEqual: return 1;
            case TokenType::Greater: case TokenType::Less: return 2;
            case TokenType::Plus: case TokenType::Minus: return 3;
            case TokenType::Star: case TokenType::Slash: return 4;
            default: return 0;
        }
    }
    NodePtr expr(int minLevel = 1) {
        NodePtr left = primary();
        while (level(peek().type) >= minLevel) {
            const Token& op = t[i++];
            auto n = make("binop", op.text, op.line);
            n->kids.push_back(std::move(left));
            n->kids.push_back(expr(level(op.type) + 1));
            left = std::move(n);
        }
        return left;
    }
    NodePtr primary() {
        const Token& tk = peek();
        if (match(TokenType::Number)) return make("num", tk.text, tk.line);
        if (match(TokenType::Identifier)) return make("var", tk.text, tk.line);
        if (match(TokenType::Minus)) {
            auto n = make("neg", "-", tk.line);
            n->kids.push_back(primary());
            return n;
        }
        if (match(TokenType::LParen)) {
            auto n = expr();
            expect(TokenType::RParen, "')'");
            return n;
        }
        fail(tk.line, "value chahiye thi");
    }
};

// ---------- Interpreter (tree-walk) ----------
struct Interpreter {
    std::unordered_map<std::string, long long> vars;  // sab variables global
    std::string out;

    long long& lookup(const Node& n) {
        auto it = vars.find(n.text);
        if (it == vars.end()) fail(n.line, "variable '" + n.text + "' inscribe nahi hua");
        return it->second;
    }
    long long eval(const Node& n) {
        if (n.kind == "num") {
            try { return std::stoll(n.text); }
            catch (const std::out_of_range&) { fail(n.line, "number bahut bada hai"); }
        }
        if (n.kind == "var") return lookup(n);
        if (n.kind == "neg") return -eval(*n.kids[0]);
        long long a = eval(*n.kids[0]), b = eval(*n.kids[1]);
        if (n.text == "+") return a + b;
        if (n.text == "-") return a - b;
        if (n.text == "*") return a * b;
        if (n.text == ">") return a > b;
        if (n.text == "<") return a < b;
        if (n.text == "==") return a == b;
        if (b == 0) fail(n.line, "zero se divide nahi kar sakte");
        return a / b;
    }
    void exec(const Node& n) {
        if (n.kind == "program" || n.kind == "block") {
            for (auto& k : n.kids) exec(*k);
        } else if (n.kind == "inscribe") {
            long long v = eval(*n.kids[0]);
            vars[n.text] = v;
        } else if (n.kind == "assign") {
            long long v = eval(*n.kids[0]);
            lookup(n) = v;
        } else if (n.kind == "proclaim") {
            const Node& v = *n.kids[0];
            out += (v.kind == "str" ? v.text : std::to_string(eval(v))) + "\n";
        } else if (n.kind == "perchance") {
            if (eval(*n.kids[0])) exec(*n.kids[1]);
            else if (n.kids.size() > 2) exec(*n.kids[2]);
        } else if (n.kind == "perpetuate") {
            while (eval(*n.kids[0])) exec(*n.kids[1]);
        }
    }
};

int dot(const Node& n, int& next, std::string& out) {
    int id = next++;
    std::string label = n.kind;
    if (!n.text.empty()) {
        label += " ";
        for (char c : n.text) {
            if (c == '"' || c == '\\') label += '\\';
            label += c;
        }
    }
    out += "  n" + std::to_string(id) + " [label=\"" + label + "\"];\n";
    for (auto& k : n.kids) {
        int child = dot(*k, next, out);
        out += "  n" + std::to_string(id) + " -> n" + std::to_string(child) + ";\n";
    }
    return id;
}
}  // namespace

NodePtr parse(const std::vector<Token>& tokens) {
    Parser p{tokens};
    auto program = Parser::make("program", "", 1);
    while (p.peek().type != TokenType::EndOfFile) program->kids.push_back(p.statement());
    return program;
}
std::string run(const Node& program) {
    Interpreter in;
    in.exec(program);
    return in.out;
}
std::string toDot(const Node& program) {
    std::string out = "digraph AST {\n";
    int next = 0;
    dot(program, next, out);
    return out + "}\n";
}
