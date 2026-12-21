# S++ Lite

A tiny programming language with its own interpreter, written in C++17.
Source goes through a **lexer**, a recursive-descent **parser** that builds an AST,
and a tree-walking **interpreter**. A desktop GUI shows the output and the AST.

> Note: this is a learning project. It is unrelated to the separate "S++" systems
> language that also exists.

![GUI screenshot](screenshot.png)

## Example

```
inscribe x = 5;
inscribe sum = 0;
perpetuate (x > 0) { sum = sum + x; x = x - 1; }
perchance (sum > 10) { proclaim "bada hai"; }
otherwise { proclaim "chhota hai"; }
proclaim sum;   // 15
```

Output:

```
bada hai
15
```

## Keywords

| Keyword | Meaning |
|---|---|
| `inscribe` | declare a variable |
| `perchance` | if |
| `otherwise` | else |
| `perpetuate` | while |
| `proclaim` | print |

Values are integers (strings only for `proclaim`). Operators: `+ - * / > < ==`,
parentheses, unary minus. Comments start with `//`. File extension: `.spl`.

## Build and run

```
g++ -std=c++17 lexer.cpp interp.cpp main.cpp -o spp
./spp demo.spl          # run a program
./spp demo.spl --dot    # print the AST in Graphviz DOT format
```

Tests:

```
g++ -std=c++17 lexer.cpp lexer_test.cpp -o lexer_test && ./lexer_test
g++ -std=c++17 lexer.cpp interp.cpp interp_test.cpp -o interp_test && ./interp_test
```

On Windows use `spp.exe` and `.\spp.exe demo.spl`.

## Desktop app

`Launch S++ Lite.cmd` starts a small Node.js server (`spp_app.js`) that opens a
window with a code editor, Run button, output panel and AST tree view.
Each run calls the C++ `spp.exe`, so build `spp.exe` first and keep it in the same folder.
Programs that run longer than 5 seconds are stopped with a timeout message.

## How it works

1. `lexer.cpp` turns source text into tokens with line numbers.
2. `interp.cpp` (`Parser`) builds the AST using recursive descent. Operator
   precedence is handled in `expr()`.
3. `interp.cpp` (`Interpreter`) walks the AST with `eval()` and `exec()`.
   Variables live in an `unordered_map`.
4. Errors (unknown variable, divide by zero, missing `;`) report the line number.

## Not supported yet

Functions, `%`, `!=`, `>=`, `<=`, string variables, local scopes.

## Credits

Built with help from Claude (lexer, parser, interpreter) and Antigravity (desktop app).
