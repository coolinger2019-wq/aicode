/*
 * mingrt.c — Ming native runtime prototype (Phase B M1).
 *
 * Self-contained C23 bytecode interpreter for the experimental
 * `ming-native-artifact/1` format. Standard C library only; no third-party
 * dependencies; no FTLC-specific stdlib usage. Must compile cleanly with both
 * gcc/clang (canonical) and FTLC (experimental optional build compiler).
 *
 * Scope is deliberately small and fail-closed: i64/bool/str/unit values,
 * checked i64 arithmetic (M4002/M4004 panic first line parity with tree/VM),
 * let/mut, if/else, while, range-for, pure function calls + recursion
 * (250-frame limit → M4005), builtins print / str, string concat and
 * interpolation. Anything else is rejected by compile-proto.mjs and by the
 * loader (magic/version/flags/checksum/section bounds/opcodes/operands).
 *
 * Exit codes: 0 success, 1 usage/IO/artifact error, 101 Ming panic.
 */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif

#define ART_MAGIC0 'M'
#define ART_MAGIC1 'N'
#define ART_MAGIC2 'G'
#define ART_MAGIC3 'A'
#define ART_MAJOR 1u
#define ART_MINOR 0u
#define ART_HDR_SIZE 52u
#define ART_REC_SIZE 20u
#define ART_FN_REC_SIZE 24u

#define MAX_FUNCS 1024u
#define MAX_LOCALS 256u
#define MAX_ARITY 64u
#define MAX_STRINGS 1000000u
#define MAX_CALL_DEPTH 250u
#define STACK_INIT 256u
#define STACK_MAX 65536u

enum {
    OP_PUSH_I64 = 1,
    OP_PUSH_BOOL = 2,
    OP_PUSH_STR = 3,
    OP_PUSH_UNIT = 4,
    OP_POP = 5,
    OP_GET_LOCAL = 10,
    OP_SET_LOCAL = 11,
    OP_ADD = 20,
    OP_SUB = 21,
    OP_MUL = 22,
    OP_DIV = 23,
    OP_MOD = 24,
    OP_NEG = 25,
    OP_NOT = 26,
    OP_EQ = 27,
    OP_NE = 28,
    OP_LT = 29,
    OP_LE = 30,
    OP_GT = 31,
    OP_GE = 32,
    OP_JMP = 40,
    OP_JMP_IF_FALSE = 41,
    OP_CALL = 50,
    OP_PRINT = 51,
    OP_STR = 52,
    OP_RETURN = 53,
    OP_COUNT = 54
};

typedef struct {
    uint8_t op;
    uint32_t line;
    uint32_t col;
    int64_t operand;
} Instr;

typedef struct {
    const uint8_t *p;
    uint32_t n;
} StrRef;

typedef struct {
    uint32_t name_idx;
    uint32_t arity;
    uint32_t nlocals;
    uint32_t entry;
    uint32_t end;
} FnRec;

typedef enum { TAG_UNIT = 0, TAG_I64 = 1, TAG_BOOL = 2, TAG_STR = 3 } Tag;

typedef struct {
    Tag tag;
    union {
        int64_t i;
        int b;
        StrRef s;
    } u;
} Value;

typedef struct {
    uint32_t fn;
    uint32_t pc;
    uint32_t ret_pc;
    uint32_t stack_base;
    Value locals[MAX_LOCALS];
} Frame;

typedef struct {
    uint8_t *buf;
    uint32_t total;
    const uint8_t *src;
    uint32_t src_len;
    StrRef *strs;
    uint32_t str_count;
    FnRec *fns;
    uint32_t fn_count;
    Instr *code;
    uint32_t code_count;
    uint32_t main_idx;
} Artifact;

/* ---------- small helpers ---------- */

static void write_all(FILE *f, const void *p, size_t n) {
    if (n == 0) return;
    (void)fwrite(p, 1, n, f);
}

static void write_cstr(FILE *f, const char *s) {
    write_all(f, s, strlen(s));
}

static uint16_t rd_u16(const uint8_t *p) {
    return (uint16_t)((uint16_t)p[0] | ((uint16_t)p[1] << 8));
}

static uint32_t rd_u32(const uint8_t *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static uint64_t rd_u64(const uint8_t *p) {
    uint64_t lo = rd_u32(p);
    uint64_t hi = rd_u32(p + 4);
    return lo | (hi << 32);
}

static int64_t u64_to_i64(uint64_t raw) {
    if (raw <= (uint64_t)INT64_MAX) return (int64_t)raw;
    return -(int64_t)(~raw) - 1;
}

static uint32_t fnv1a32(const uint8_t *p, size_t n) {
    uint32_t h = 2166136261u;
    for (size_t i = 0; i < n; i++) {
        h ^= (uint32_t)p[i];
        h *= 16777619u;
    }
    return h;
}

static uint32_t u32_to_dec(uint32_t v, char *out) {
    char tmp[16];
    uint32_t n = 0;
    if (v == 0) { out[0] = '0'; return 1; }
    while (v > 0) { tmp[n++] = (char)('0' + (v % 10u)); v /= 10u; }
    for (uint32_t i = 0; i < n; i++) out[i] = tmp[n - 1 - i];
    return n;
}

static uint32_t u64_to_dec(uint64_t v, char *out) {
    char tmp[32];
    uint32_t n = 0;
    if (v == 0) { out[0] = '0'; return 1; }
    while (v > 0) { tmp[n++] = (char)('0' + (v % 10u)); v /= 10u; }
    for (uint32_t i = 0; i < n; i++) out[i] = tmp[n - 1 - i];
    return n;
}

/* Decimal for int64 (including INT64_MIN) without UB. */
static uint32_t i64_to_dec(int64_t v, char *out) {
    uint64_t mag;
    uint32_t pos = 0;
    if (v < 0) {
        out[pos++] = '-';
        mag = (uint64_t)(-(v + 1)) + 1u;
    } else {
        mag = (uint64_t)v;
    }
    return pos + u64_to_dec(mag, out + pos);
}

static void write_u32(FILE *f, uint32_t v) {
    char b[16];
    uint32_t n = u32_to_dec(v, b);
    write_all(f, b, n);
}

static void write_i64(FILE *f, int64_t v) {
    char b[32];
    uint32_t n = i64_to_dec(v, b);
    write_all(f, b, n);
}

static void write_hex32(FILE *f, uint32_t v) {
    static const char *hex = "0123456789abcdef";
    char b[10];
    b[0] = '0'; b[1] = 'x';
    for (int i = 0; i < 8; i++) b[2 + i] = hex[(v >> (28 - 4 * i)) & 0xFu];
    write_all(f, b, 10);
}

static void artifact_error(const char *msg) {
    write_cstr(stderr, "mingrt: artifact error: ");
    write_cstr(stderr, msg);
    write_cstr(stderr, "\n");
    exit(1);
}

static void artifact_error_u(const char *prefix, uint32_t v, const char *suffix) {
    write_cstr(stderr, "mingrt: artifact error: ");
    write_cstr(stderr, prefix);
    write_u32(stderr, v);
    write_cstr(stderr, suffix);
    write_cstr(stderr, "\n");
    exit(1);
}

static void usage_error(const char *msg) {
    write_cstr(stderr, "mingrt: ");
    write_cstr(stderr, msg);
    write_cstr(stderr, "\nusage: mingrt <artifact.mingc>\n");
    exit(1);
}

/* ---------- arena for runtime-created strings ---------- */

typedef struct ArenaBlk {
    struct ArenaBlk *next;
    size_t size;
} ArenaBlk;

static ArenaBlk *arena_head = NULL;

static void *arena_alloc(size_t n) {
    ArenaBlk *b = (ArenaBlk *)malloc(sizeof(ArenaBlk) + n);
    if (!b) {
        (void)fflush(stdout);
        write_cstr(stderr, "mingrt: out of memory\n");
        exit(1);
    }
    b->next = arena_head;
    b->size = n;
    arena_head = b;
    return (void *)(b + 1);
}

static void arena_free_all(void) {
    ArenaBlk *b = arena_head;
    while (b) {
        ArenaBlk *next = b->next;
        free(b);
        b = next;
    }
    arena_head = NULL;
}

/* ---------- artifact loader ---------- */

static uint8_t *read_file_bytes(const char *path, uint32_t *out_len) {
    FILE *f = fopen(path, "rb");
    if (!f) {
        write_cstr(stderr, "mingrt: cannot open artifact '");
        write_cstr(stderr, path);
        write_cstr(stderr, "'\n");
        exit(1);
    }
    if (fseek(f, 0, SEEK_END) != 0) {
        fclose(f);
        write_cstr(stderr, "mingrt: cannot seek artifact\n");
        exit(1);
    }
    long sz = ftell(f);
    if (sz < 0) {
        fclose(f);
        write_cstr(stderr, "mingrt: cannot size artifact\n");
        exit(1);
    }
    if ((unsigned long)sz > 0xFFFFFFFFul) {
        fclose(f);
        write_cstr(stderr, "mingrt: artifact too large\n");
        exit(1);
    }
    if (fseek(f, 0, SEEK_SET) != 0) {
        fclose(f);
        write_cstr(stderr, "mingrt: cannot rewind artifact\n");
        exit(1);
    }
    uint8_t *buf = (uint8_t *)malloc((size_t)sz + 1u);
    if (!buf) {
        fclose(f);
        write_cstr(stderr, "mingrt: out of memory\n");
        exit(1);
    }
    if (sz > 0 && fread(buf, 1, (size_t)sz, f) != (size_t)sz) {
        fclose(f);
        free(buf);
        write_cstr(stderr, "mingrt: cannot read artifact\n");
        exit(1);
    }
    fclose(f);
    buf[sz] = 0;
    *out_len = (uint32_t)sz;
    return buf;
}

static int bytes_eq(const uint8_t *p, uint32_t n, const char *s) {
    size_t m = strlen(s);
    return (size_t)n == m && memcmp(p, s, m) == 0;
}

static void validate_instr_operand(const Instr *ins, uint32_t fn_idx, const Artifact *art, uint32_t pc) {
    const FnRec *f = &art->fns[fn_idx];
    switch (ins->op) {
        case OP_PUSH_I64:
            /* any int64 literal value */
            break;
        case OP_PUSH_UNIT:
        case OP_POP:
        case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV: case OP_MOD:
        case OP_NEG: case OP_NOT:
        case OP_EQ: case OP_NE: case OP_LT: case OP_LE: case OP_GT: case OP_GE:
        case OP_PRINT: case OP_STR: case OP_RETURN:
            if (ins->operand != 0) artifact_error_u("non-zero operand at instruction ", pc, "");
            break;
        case OP_PUSH_BOOL:
            if (ins->operand != 0 && ins->operand != 1) artifact_error_u("invalid bool operand at instruction ", pc, "");
            break;
        case OP_PUSH_STR:
            if (ins->operand < 0 || (uint64_t)ins->operand >= (uint64_t)art->str_count)
                artifact_error_u("string index out of range at instruction ", pc, "");
            break;
        case OP_GET_LOCAL:
        case OP_SET_LOCAL:
            if (ins->operand < 0 || (uint64_t)ins->operand >= (uint64_t)f->nlocals)
                artifact_error_u("local slot out of range at instruction ", pc, "");
            break;
        case OP_JMP:
        case OP_JMP_IF_FALSE:
            if (ins->operand < (int64_t)f->entry || ins->operand >= (int64_t)f->end)
                artifact_error_u("jump target out of function at instruction ", pc, "");
            break;
        case OP_CALL:
            if (ins->operand < 0 || (uint64_t)ins->operand >= (uint64_t)art->fn_count)
                artifact_error_u("call target out of range at instruction ", pc, "");
            break;
        default:
            artifact_error_u("unknown opcode at instruction ", pc, "");
    }
}

static void load_artifact(const char *path, Artifact *art) {
    memset(art, 0, sizeof(*art));
    uint8_t *buf = read_file_bytes(path, &art->total);
    art->buf = buf;
    if (art->total < ART_HDR_SIZE) artifact_error("file too small for header");
    if (buf[0] != ART_MAGIC0 || buf[1] != ART_MAGIC1 || buf[2] != ART_MAGIC2 || buf[3] != ART_MAGIC3)
        artifact_error("bad magic (not a ming-native-artifact)");
    uint16_t major = rd_u16(buf + 4);
    uint16_t minor = rd_u16(buf + 6);
    if (major != ART_MAJOR || minor != ART_MINOR) {
        write_cstr(stderr, "mingrt: artifact error: unsupported artifact version ");
        write_u32(stderr, major);
        write_cstr(stderr, ".");
        write_u32(stderr, minor);
        write_cstr(stderr, " (runtime supports 1.0)\n");
        exit(1);
    }
    uint32_t flags = rd_u32(buf + 8);
    if (flags != 0) {
        write_cstr(stderr, "mingrt: artifact error: unsupported artifact flags ");
        write_hex32(stderr, flags);
        write_cstr(stderr, " (runtime supports 0)\n");
        exit(1);
    }
    uint32_t checksum = rd_u32(buf + 12);
    uint32_t total = rd_u32(buf + 16);
    if (total != art->total) artifact_error("total_size does not match file size");
    uint32_t calc = fnv1a32(buf + 16, (size_t)total - 16u);
    if (calc != checksum) {
        write_cstr(stderr, "mingrt: artifact error: checksum mismatch (stored ");
        write_hex32(stderr, checksum);
        write_cstr(stderr, ", computed ");
        write_hex32(stderr, calc);
        write_cstr(stderr, ")\n");
        exit(1);
    }
    uint32_t src_off = rd_u32(buf + 20), src_len = rd_u32(buf + 24);
    uint32_t str_off = rd_u32(buf + 28), str_len = rd_u32(buf + 32);
    uint32_t fn_off = rd_u32(buf + 36), fn_len = rd_u32(buf + 40);
    uint32_t code_off = rd_u32(buf + 44), code_len = rd_u32(buf + 48);
    if (src_off != ART_HDR_SIZE) artifact_error("source section does not start after header");
    if ((uint64_t)str_off != (uint64_t)src_off + src_len) artifact_error("string section offset mismatch");
    if ((uint64_t)fn_off != (uint64_t)str_off + str_len) artifact_error("function section offset mismatch");
    if ((uint64_t)code_off != (uint64_t)fn_off + fn_len) artifact_error("code section offset mismatch");
    if ((uint64_t)code_off + code_len != (uint64_t)total) artifact_error("section lengths do not sum to file size");

    art->src = buf + src_off;
    art->src_len = src_len;

    /* --- string table: u32 count, then [u32 len, bytes] --- */
    if (str_len < 4u) artifact_error("string section too small");
    const uint8_t *sp = buf + str_off;
    uint32_t str_count = rd_u32(sp);
    if (str_count > MAX_STRINGS) artifact_error_u("too many strings: ", str_count, "");
    StrRef *strs = (StrRef *)calloc(str_count ? str_count : 1u, sizeof(StrRef));
    if (!strs) artifact_error("out of memory (strings)");
    uint64_t pos = 4u;
    for (uint32_t i = 0; i < str_count; i++) {
        if (pos + 4u > (uint64_t)str_len) artifact_error_u("truncated string entry ", i, "");
        uint32_t slen = rd_u32(sp + pos);
        pos += 4u;
        if (pos + (uint64_t)slen > (uint64_t)str_len) artifact_error_u("string bytes out of range at entry ", i, "");
        strs[i].p = sp + pos;
        strs[i].n = slen;
        pos += (uint64_t)slen;
    }
    if (pos != (uint64_t)str_len) artifact_error("trailing bytes in string section");
    art->strs = strs;
    art->str_count = str_count;

    /* --- function table: u32 count, then 24-byte records --- */
    if (fn_len < 4u) artifact_error("function section too small");
    const uint8_t *fp = buf + fn_off;
    uint32_t fn_count = rd_u32(fp);
    if (fn_count == 0u) artifact_error("function table is empty");
    if (fn_count > MAX_FUNCS) artifact_error_u("too many functions: ", fn_count, "");
    if ((uint64_t)fn_len != 4u + (uint64_t)fn_count * ART_FN_REC_SIZE) artifact_error("function section size mismatch");
    FnRec *fns = (FnRec *)calloc(fn_count, sizeof(FnRec));
    if (!fns) artifact_error("out of memory (functions)");
    for (uint32_t i = 0; i < fn_count; i++) {
        const uint8_t *rp = fp + 4u + (uint64_t)i * ART_FN_REC_SIZE;
        FnRec *f = &fns[i];
        f->name_idx = rd_u32(rp + 0);
        f->arity = rd_u32(rp + 4);
        f->nlocals = rd_u32(rp + 8);
        f->entry = rd_u32(rp + 12);
        f->end = rd_u32(rp + 16);
        uint32_t reserved = rd_u32(rp + 20);
        if (f->name_idx >= str_count) artifact_error_u("function name index out of range at function ", i, "");
        if (reserved != 0) artifact_error_u("non-zero reserved field at function ", i, "");
        if (f->arity > MAX_ARITY) artifact_error_u("function arity too large at function ", i, "");
        if (f->nlocals > MAX_LOCALS) artifact_error_u("function locals too large at function ", i, "");
        if (f->arity > f->nlocals) artifact_error_u("function arity exceeds local slots at function ", i, "");
        if (f->entry >= f->end) artifact_error_u("invalid function code range at function ", i, "");
    }
    art->fns = fns;
    art->fn_count = fn_count;

    /* --- code section: fixed 20-byte records --- */
    if (code_len % ART_REC_SIZE != 0u) artifact_error("code section length is not a multiple of 20");
    uint32_t code_count = code_len / ART_REC_SIZE;
    if (code_count == 0u) artifact_error("code section is empty");
    Instr *code = (Instr *)calloc(code_count, sizeof(Instr));
    if (!code) artifact_error("out of memory (code)");
    const uint8_t *cp = buf + code_off;
    for (uint32_t pc = 0; pc < code_count; pc++) {
        const uint8_t *rp = cp + (uint64_t)pc * ART_REC_SIZE;
        Instr *ins = &code[pc];
        ins->op = rp[0];
        uint8_t pad0 = rp[1];
        uint16_t pad1 = rd_u16(rp + 2);
        ins->line = rd_u32(rp + 4);
        ins->col = rd_u32(rp + 8);
        /* operand stored as little-endian two's complement i64 */
        ins->operand = u64_to_i64(rd_u64(rp + 12));
        if (pad0 != 0u || pad1 != 0u) artifact_error_u("non-zero padding at instruction ", pc, "");
        if (ins->op == 0u || ins->op >= OP_COUNT) artifact_error_u("unknown opcode at instruction ", pc, "");
    }
    art->code = code;
    art->code_count = code_count;

    /* function code ranges must partition [0, code_count) in order */
    uint32_t expect = 0;
    for (uint32_t i = 0; i < fn_count; i++) {
        FnRec *f = &fns[i];
        if (f->entry != expect) artifact_error_u("function code ranges are not contiguous at function ", i, "");
        if (f->end > code_count) artifact_error_u("function code range exceeds code section at function ", i, "");
        expect = f->end;
    }
    if (expect != code_count) artifact_error("code section has bytes outside any function");

    /* validate instruction operands per owning function; every function must
     * end with RETURN so execution can never fall off the end of a function
     * into another function or past the code section. */
    for (uint32_t fi = 0; fi < fn_count; fi++) {
        const FnRec *f = &fns[fi];
        if (code[f->end - 1u].op != OP_RETURN) {
            artifact_error_u("function does not end with RETURN at function ", fi, "");
        }
        for (uint32_t pc = f->entry; pc < f->end; pc++) {
            validate_instr_operand(&code[pc], fi, art, pc);
        }
    }

    /* locate unique main */
    uint32_t main_idx = 0;
    uint32_t main_hits = 0;
    for (uint32_t i = 0; i < fn_count; i++) {
        const StrRef *nm = &strs[fns[i].name_idx];
        if (bytes_eq(nm->p, nm->n, "main")) {
            main_idx = i;
            main_hits++;
        }
    }
    if (main_hits == 0u) artifact_error("artifact has no main function");
    if (main_hits > 1u) artifact_error("artifact has duplicate main functions");
    if (fns[main_idx].arity != 0u) artifact_error("main function must have arity 0");
    /* reject duplicate function names (compiler enforces uniqueness; keeps
     * artifact function table unambiguous) */
    for (uint32_t i = 0; i < fn_count; i++) {
        const StrRef *a = &strs[fns[i].name_idx];
        for (uint32_t j = i + 1u; j < fn_count; j++) {
            const StrRef *b = &strs[fns[j].name_idx];
            if (a->n == b->n && (a->n == 0u || memcmp(a->p, b->p, a->n) == 0)) {
                artifact_error_u("duplicate function name at function ", j, "");
            }
        }
    }
    art->main_idx = main_idx;
}

static void free_artifact(Artifact *art) {
    free(art->strs);
    free(art->fns);
    free(art->code);
    free(art->buf);
    memset(art, 0, sizeof(*art));
}

/* ---------- panic helper (needs artifact source path) ---------- */

static const Artifact *g_art = NULL;

static void panic_at(const char *code, const char *name, uint32_t line, uint32_t col, const char *msg) {
    (void)fflush(stdout);
    write_all(stderr, g_art->src, g_art->src_len);
    write_cstr(stderr, ":");
    write_u32(stderr, line);
    write_cstr(stderr, ":");
    write_u32(stderr, col);
    write_cstr(stderr, ": error ");
    write_cstr(stderr, code);
    write_cstr(stderr, "[");
    write_cstr(stderr, name);
    write_cstr(stderr, "]: ");
    write_cstr(stderr, msg);
    write_cstr(stderr, "\n");
    (void)fflush(stderr);
    /* free arena to keep leak-checkers quiet; process exit reclaims the rest */
    arena_free_all();
    exit(101);
}

/* Panic message builder: bounded append helpers. */
typedef struct {
    char buf[512];
    uint32_t len;
} MsgBuf;

static void mb_init(MsgBuf *m) { m->len = 0; m->buf[0] = 0; }

static void mb_str(MsgBuf *m, const char *s) {
    size_t n = strlen(s);
    if (m->len + n >= sizeof(m->buf)) n = sizeof(m->buf) - 1u - m->len;
    memcpy(m->buf + m->len, s, n);
    m->len += (uint32_t)n;
    m->buf[m->len] = 0;
}

static void mb_i64(MsgBuf *m, int64_t v) {
    char tmp[32];
    uint32_t n = i64_to_dec(v, tmp);
    if (m->len + n >= sizeof(m->buf)) n = (uint32_t)(sizeof(m->buf) - 1u - m->len);
    memcpy(m->buf + m->len, tmp, n);
    m->len += n;
    m->buf[m->len] = 0;
}

static void panic_type(uint32_t line, uint32_t col, const char *what) {
    panic_at("M4001", "panic", line, col, what);
}

static void panic_overflow(char op, int64_t a, int64_t b, uint32_t line, uint32_t col) {
    MsgBuf m;
    mb_init(&m);
    mb_str(&m, "整数");
    char ops[2];
    ops[0] = op; ops[1] = 0;
    mb_str(&m, ops);
    mb_str(&m, "溢出:");
    mb_i64(&m, a);
    mb_str(&m, " ");
    mb_str(&m, ops);
    mb_str(&m, " ");
    mb_i64(&m, b);
    mb_str(&m, " 超出 i64 范围");
    panic_at("M4002", "integer-overflow", line, col, m.buf);
}

static void panic_divzero(char op, int64_t a, uint32_t line, uint32_t col) {
    MsgBuf m;
    mb_init(&m);
    mb_str(&m, op == '/' ? "整数除零:" : "整数取模零:");
    mb_i64(&m, a);
    mb_str(&m, " ");
    char ops[2];
    ops[0] = op; ops[1] = 0;
    mb_str(&m, ops);
    mb_str(&m, " 0");
    panic_at("M4004", "division-by-zero", line, col, m.buf);
}

static void panic_divoverflow(int64_t a, int64_t b, uint32_t line, uint32_t col) {
    MsgBuf m;
    mb_init(&m);
    mb_str(&m, "整数除法溢出:");
    mb_i64(&m, a);
    mb_str(&m, " / ");
    mb_i64(&m, b);
    panic_at("M4002", "integer-overflow", line, col, m.buf);
}

static void panic_negoverflow(int64_t a, uint32_t line, uint32_t col) {
    MsgBuf m;
    mb_init(&m);
    mb_str(&m, "整数取负溢出:-");
    mb_i64(&m, a);
    mb_str(&m, " 超出范围");
    panic_at("M4002", "integer-overflow", line, col, m.buf);
}

static void panic_stackoverflow(uint32_t line, uint32_t col) {
    panic_at("M4005", "stack-overflow", line, col,
             "调用栈过深(>250 层递归);如需更深递归请改写为循环");
}

/* ---------- value constructors ---------- */

static Value v_unit(void) {
    Value v;
    v.tag = TAG_UNIT;
    v.u.i = 0;
    return v;
}

static Value v_i64(int64_t x) {
    Value v;
    v.tag = TAG_I64;
    v.u.i = x;
    return v;
}

static Value v_bool(int b) {
    Value v;
    v.tag = TAG_BOOL;
    v.u.b = b ? 1 : 0;
    return v;
}

static Value v_str(const uint8_t *p, uint32_t n) {
    Value v;
    v.tag = TAG_STR;
    v.u.s.p = p;
    v.u.s.n = n;
    return v;
}

static const uint8_t STR_TRUE[] = "true";
static const uint8_t STR_FALSE[] = "false";
static const uint8_t STR_UNIT[] = "()";

/* ---------- display / conversion ---------- */

static void write_value(FILE *f, Value v) {
    switch (v.tag) {
        case TAG_UNIT:
            write_all(f, STR_UNIT, 2u);
            break;
        case TAG_I64:
            write_i64(f, v.u.i);
            break;
        case TAG_BOOL:
            if (v.u.b) write_all(f, STR_TRUE, 4u);
            else write_all(f, STR_FALSE, 5u);
            break;
        case TAG_STR:
            write_all(f, v.u.s.p, v.u.s.n);
            break;
    }
}

/* displayStr(v) -> new string Value (str literal values reused as-is). */
static Value display_to_value(Value v) {
    switch (v.tag) {
        case TAG_STR:
            return v;
        case TAG_BOOL:
            return v.u.b ? v_str(STR_TRUE, 4u) : v_str(STR_FALSE, 5u);
        case TAG_UNIT:
            return v_str(STR_UNIT, 2u);
        case TAG_I64: {
            char tmp[32];
            uint32_t n = i64_to_dec(v.u.i, tmp);
            uint8_t *dst = (uint8_t *)arena_alloc((size_t)n);
            memcpy(dst, tmp, n);
            return v_str(dst, n);
        }
    }
    return v_unit();
}

static Value str_concat(Value a, Value b, uint32_t line, uint32_t col) {
    uint64_t total = (uint64_t)a.u.s.n + (uint64_t)b.u.s.n;
    if (total > 0xFFFFFFFEull) panic_type(line, col, "字符串拼接超过长度上限");
    uint8_t *dst = (uint8_t *)arena_alloc((size_t)total + 1u);
    if (a.u.s.n) memcpy(dst, a.u.s.p, a.u.s.n);
    if (b.u.s.n) memcpy(dst + a.u.s.n, b.u.s.p, b.u.s.n);
    dst[total] = 0;
    return v_str(dst, (uint32_t)total);
}

static int str_eq(Value a, Value b) {
    if (a.u.s.n != b.u.s.n) return 0;
    if (a.u.s.n == 0u) return 1;
    return memcmp(a.u.s.p, b.u.s.p, a.u.s.n) == 0;
}

/* UTF-16 code-unit stream over UTF-8 (Ming strings are JS strings; `<` compares
 * UTF-16 code units). Decodes one code point at a time, yielding surrogate
 * pairs for astral code points. Malformed bytes are consumed as single units
 * (artifacts are produced from validated UTF-8 source, so this is defensive). */
typedef struct {
    const uint8_t *p;
    uint32_t n;
    uint32_t i;
    int have_low;
    uint32_t low;
} U16Iter;

static void u16_init(U16Iter *it, Value s) {
    it->p = s.u.s.p;
    it->n = s.u.s.n;
    it->i = 0;
    it->have_low = 0;
    it->low = 0;
}

static int u16_next(U16Iter *it, uint32_t *out) {
    if (it->have_low) {
        *out = it->low;
        it->have_low = 0;
        return 1;
    }
    if (it->i >= it->n) return 0;
    uint8_t c = it->p[it->i];
    uint32_t cp;
    uint32_t need;
    if (c < 0x80u) { cp = c; need = 0; it->i += 1; }
    else if ((c & 0xE0u) == 0xC0u) { cp = c & 0x1Fu; need = 1; it->i += 1; }
    else if ((c & 0xF0u) == 0xE0u) { cp = c & 0x0Fu; need = 2; it->i += 1; }
    else if ((c & 0xF8u) == 0xF0u) { cp = c & 0x07u; need = 3; it->i += 1; }
    else { cp = c; need = 0; it->i += 1; }
    for (uint32_t k = 0; k < need; k++) {
        if (it->i >= it->n) break;
        uint8_t cc = it->p[it->i];
        if ((cc & 0xC0u) != 0x80u) break;
        cp = (cp << 6) | (uint32_t)(cc & 0x3Fu);
        it->i += 1;
    }
    if (cp <= 0xFFFFu) {
        *out = cp;
        return 1;
    }
    /* astral: high surrogate first, then low */
    cp -= 0x10000u;
    *out = 0xD800u + (cp >> 10);
    it->low = 0xDC00u + (cp & 0x3FFu);
    it->have_low = 1;
    return 1;
}

static int str_cmp_u16(Value a, Value b) {
    U16Iter ia, ib;
    u16_init(&ia, a);
    u16_init(&ib, b);
    for (;;) {
        uint32_t ua = 0, ub = 0;
        int ha = u16_next(&ia, &ua);
        int hb = u16_next(&ib, &ub);
        if (!ha && !hb) return 0;
        if (!ha) return -1;
        if (!hb) return 1;
        if (ua < ub) return -1;
        if (ua > ub) return 1;
    }
}

/* ---------- checked i64 arithmetic ---------- */

static int add_overflow(int64_t a, int64_t b, int64_t *out) {
    if (b > 0 && a > INT64_MAX - b) return 1;
    if (b < 0 && a < INT64_MIN - b) return 1;
    *out = a + b;
    return 0;
}

static int sub_overflow(int64_t a, int64_t b, int64_t *out) {
    if (b < 0 && a > INT64_MAX + b) return 1;
    if (b > 0 && a < INT64_MIN + b) return 1;
    *out = a - b;
    return 0;
}

static int mul_overflow(int64_t a, int64_t b, int64_t *out) {
    if (a == 0 || b == 0) { *out = 0; return 0; }
    if (a > 0) {
        if (b > 0) {
            if (a > INT64_MAX / b) return 1;
        } else {
            if (b < INT64_MIN / a) return 1;
        }
    } else {
        if (b > 0) {
            if (a < INT64_MIN / b) return 1;
        } else {
            if (b < INT64_MAX / a) return 1;
        }
    }
    *out = a * b;
    return 0;
}

/* ---------- operand stack ---------- */

typedef struct {
    Value *v;
    uint32_t sp;
    uint32_t cap;
} VStack;

static void stack_init(VStack *s) {
    s->cap = STACK_INIT;
    s->sp = 0;
    s->v = (Value *)malloc(sizeof(Value) * s->cap);
    if (!s->v) {
        write_cstr(stderr, "mingrt: out of memory\n");
        exit(1);
    }
}

static void stack_free(VStack *s) {
    free(s->v);
    s->v = NULL;
    s->sp = 0;
    s->cap = 0;
}

static void stack_push(VStack *s, Value v) {
    if (s->sp >= s->cap) {
        if (s->cap >= STACK_MAX) panic_type(0, 0, "操作数栈超过上限");
        uint32_t ncap = s->cap * 2u;
        if (ncap > STACK_MAX) ncap = STACK_MAX;
        Value *nv = (Value *)realloc(s->v, sizeof(Value) * ncap);
        if (!nv) {
            write_cstr(stderr, "mingrt: out of memory\n");
            exit(1);
        }
        s->v = nv;
        s->cap = ncap;
    }
    s->v[s->sp++] = v;
}

static Value stack_pop(VStack *s, uint32_t line, uint32_t col) {
    if (s->sp == 0u) panic_type(line, col, "操作数栈下溢(工件非法)");
    return s->v[--s->sp];
}

/* ---------- interpreter ---------- */

static int run(const Artifact *art) {
    g_art = art;
    VStack st;
    stack_init(&st);
    Frame *frames = (Frame *)calloc((size_t)MAX_CALL_DEPTH + 1u, sizeof(Frame));
    if (!frames) {
        write_cstr(stderr, "mingrt: out of memory\n");
        exit(1);
    }
    uint32_t depth = 1u;
    frames[0].fn = art->main_idx;
    frames[0].pc = art->fns[art->main_idx].entry;
    frames[0].ret_pc = 0u;
    frames[0].stack_base = 0u;
    {
        const FnRec *mf = &art->fns[art->main_idx];
        for (uint32_t i = 0; i < mf->nlocals; i++) frames[0].locals[i] = v_unit();
    }

    for (;;) {
        Frame *fr = &frames[depth - 1u];
        if (fr->fn >= art->fn_count) panic_at("M4001", "panic", 0, 0, "帧函数越界(工件非法)");
        const FnRec *fn = &art->fns[fr->fn];
        uint32_t pc = fr->pc;
        /* Defense in depth: loader requires every function to end in RETURN
         * and validates jump/call targets, but never fetch outside the
         * owning function's [entry, end) or past the code section. */
        if (pc < fn->entry || pc >= fn->end || pc >= art->code_count) {
            panic_at("M4001", "panic", 0, 0, "指令指针越界(工件非法)");
        }
        const Instr *ins = &art->code[pc];
        uint32_t line = ins->line;
        uint32_t col = ins->col;
        fr->pc = pc + 1u;

        switch (ins->op) {
            case OP_PUSH_I64:
                stack_push(&st, v_i64(ins->operand));
                break;
            case OP_PUSH_BOOL:
                stack_push(&st, v_bool(ins->operand != 0));
                break;
            case OP_PUSH_STR: {
                if (ins->operand < 0 || (uint64_t)ins->operand >= (uint64_t)art->str_count)
                    panic_type(line, col, "字符串索引越界(工件非法)");
                const StrRef *sr = &art->strs[(uint32_t)ins->operand];
                stack_push(&st, v_str(sr->p, sr->n));
                break;
            }
            case OP_PUSH_UNIT:
                stack_push(&st, v_unit());
                break;
            case OP_POP:
                (void)stack_pop(&st, line, col);
                break;
            case OP_GET_LOCAL: {
                uint32_t idx = (uint32_t)ins->operand;
                if (idx >= fn->nlocals) panic_type(line, col, "局部槽越界(工件非法)");
                stack_push(&st, fr->locals[idx]);
                break;
            }
            case OP_SET_LOCAL: {
                uint32_t idx = (uint32_t)ins->operand;
                Value v = stack_pop(&st, line, col);
                if (idx >= fn->nlocals) panic_type(line, col, "局部槽越界(工件非法)");
                fr->locals[idx] = v;
                break;
            }
            case OP_ADD: {
                Value b = stack_pop(&st, line, col);
                Value a = stack_pop(&st, line, col);
                if (a.tag == TAG_I64 && b.tag == TAG_I64) {
                    int64_t r = 0;
                    if (add_overflow(a.u.i, b.u.i, &r)) panic_overflow('+', a.u.i, b.u.i, line, col);
                    stack_push(&st, v_i64(r));
                } else if (a.tag == TAG_STR && b.tag == TAG_STR) {
                    stack_push(&st, str_concat(a, b, line, col));
                } else {
                    panic_type(line, col, "运算符 \"+\" 类型不匹配(运行时)");
                }
                break;
            }
            case OP_SUB: {
                Value b = stack_pop(&st, line, col);
                Value a = stack_pop(&st, line, col);
                if (a.tag != TAG_I64 || b.tag != TAG_I64) panic_type(line, col, "运算符 \"-\" 类型不匹配(运行时)");
                int64_t r = 0;
                if (sub_overflow(a.u.i, b.u.i, &r)) panic_overflow('-', a.u.i, b.u.i, line, col);
                stack_push(&st, v_i64(r));
                break;
            }
            case OP_MUL: {
                Value b = stack_pop(&st, line, col);
                Value a = stack_pop(&st, line, col);
                if (a.tag != TAG_I64 || b.tag != TAG_I64) panic_type(line, col, "运算符 \"*\" 类型不匹配(运行时)");
                int64_t r = 0;
                if (mul_overflow(a.u.i, b.u.i, &r)) panic_overflow('*', a.u.i, b.u.i, line, col);
                stack_push(&st, v_i64(r));
                break;
            }
            case OP_DIV: {
                Value b = stack_pop(&st, line, col);
                Value a = stack_pop(&st, line, col);
                if (a.tag != TAG_I64 || b.tag != TAG_I64) panic_type(line, col, "运算符 \"/\" 类型不匹配(运行时)");
                if (b.u.i == 0) panic_divzero('/', a.u.i, line, col);
                if (a.u.i == INT64_MIN && b.u.i == -1) panic_divoverflow(a.u.i, b.u.i, line, col);
                stack_push(&st, v_i64(a.u.i / b.u.i));
                break;
            }
            case OP_MOD: {
                Value b = stack_pop(&st, line, col);
                Value a = stack_pop(&st, line, col);
                if (a.tag != TAG_I64 || b.tag != TAG_I64) panic_type(line, col, "运算符 \"%\" 类型不匹配(运行时)");
                if (b.u.i == 0) panic_divzero('%', a.u.i, line, col);
                if (a.u.i == INT64_MIN && b.u.i == -1) stack_push(&st, v_i64(0));
                else stack_push(&st, v_i64(a.u.i % b.u.i));
                break;
            }
            case OP_NEG: {
                Value a = stack_pop(&st, line, col);
                if (a.tag != TAG_I64) panic_type(line, col, "一元 \"-\" 类型不匹配(运行时)");
                if (a.u.i == INT64_MIN) panic_negoverflow(a.u.i, line, col);
                stack_push(&st, v_i64(-a.u.i));
                break;
            }
            case OP_NOT: {
                Value a = stack_pop(&st, line, col);
                if (a.tag != TAG_BOOL) panic_type(line, col, "一元 \"!\" 类型不匹配(运行时)");
                stack_push(&st, v_bool(!a.u.b));
                break;
            }
            case OP_EQ:
            case OP_NE: {
                Value b = stack_pop(&st, line, col);
                Value a = stack_pop(&st, line, col);
                int eq;
                if (a.tag != b.tag) {
                    panic_type(line, col, "相等比较类型不匹配(运行时)");
                    eq = 0;
                } else if (a.tag == TAG_I64) eq = (a.u.i == b.u.i);
                else if (a.tag == TAG_BOOL) eq = (a.u.b == b.u.b);
                else if (a.tag == TAG_STR) eq = str_eq(a, b);
                else eq = 1;
                stack_push(&st, v_bool(ins->op == OP_EQ ? eq : !eq));
                break;
            }
            case OP_LT:
            case OP_LE:
            case OP_GT:
            case OP_GE: {
                Value b = stack_pop(&st, line, col);
                Value a = stack_pop(&st, line, col);
                int cmp;
                if (a.tag == TAG_I64 && b.tag == TAG_I64) {
                    cmp = a.u.i < b.u.i ? -1 : (a.u.i > b.u.i ? 1 : 0);
                } else if (a.tag == TAG_STR && b.tag == TAG_STR) {
                    cmp = str_cmp_u16(a, b);
                } else {
                    panic_type(line, col, "顺序比较类型不匹配(运行时)");
                    cmp = 0;
                }
                int res = 0;
                if (ins->op == OP_LT) res = cmp < 0;
                else if (ins->op == OP_LE) res = cmp <= 0;
                else if (ins->op == OP_GT) res = cmp > 0;
                else res = cmp >= 0;
                stack_push(&st, v_bool(res));
                break;
            }
            case OP_JMP: {
                if (ins->operand < (int64_t)fn->entry || ins->operand >= (int64_t)fn->end)
                    panic_type(line, col, "跳转目标越界(工件非法)");
                fr->pc = (uint32_t)ins->operand;
                break;
            }
            case OP_JMP_IF_FALSE: {
                Value c = stack_pop(&st, line, col);
                if (c.tag != TAG_BOOL) panic_type(line, col, "条件不是 bool(运行时)");
                if (!c.u.b) {
                    if (ins->operand < (int64_t)fn->entry || ins->operand >= (int64_t)fn->end)
                        panic_type(line, col, "跳转目标越界(工件非法)");
                    fr->pc = (uint32_t)ins->operand;
                }
                break;
            }
            case OP_CALL: {
                if (ins->operand < 0 || (uint64_t)ins->operand >= (uint64_t)art->fn_count)
                    panic_type(line, col, "调用目标越界(工件非法)");
                uint32_t callee = (uint32_t)ins->operand;
                const FnRec *cf = &art->fns[callee];
                if (depth >= MAX_CALL_DEPTH) {
                    /* Would push depth to MAX_CALL_DEPTH+1 = 251 > 250. */
                    panic_stackoverflow(line, col);
                }
                if (st.sp < fr->stack_base + cf->arity) panic_type(line, col, "调用参数栈下溢(工件非法)");
                uint32_t new_base = st.sp - cf->arity;
                Frame *nf = &frames[depth];
                nf->fn = callee;
                nf->pc = cf->entry;
                nf->ret_pc = fr->pc;
                nf->stack_base = new_base;
                for (uint32_t i = 0; i < cf->nlocals; i++) nf->locals[i] = v_unit();
                for (uint32_t i = 0; i < cf->arity; i++) nf->locals[i] = st.v[new_base + i];
                st.sp = new_base;
                depth++;
                break;
            }
            case OP_PRINT: {
                Value v = stack_pop(&st, line, col);
                write_value(stdout, v);
                (void)fputc('\n', stdout);
                stack_push(&st, v_unit());
                break;
            }
            case OP_STR: {
                Value v = stack_pop(&st, line, col);
                stack_push(&st, display_to_value(v));
                break;
            }
            case OP_RETURN: {
                Value rv = stack_pop(&st, line, col);
                uint32_t base = fr->stack_base;
                st.sp = base;
                if (depth == 1u) {
                    /* main finished */
                    (void)fflush(stdout);
                    int code = 0;
                    if (rv.tag == TAG_I64) {
                        int64_t x = rv.u.i;
                        int64_t m = x % 256;
                        if (m < 0) m += 256;
                        code = (int)m;
                    } else if (rv.tag != TAG_UNIT) {
                        panic_type(line, col, "main 返回类型非法(运行时)");
                    }
                    free(frames);
                    stack_free(&st);
                    arena_free_all();
                    return code;
                }
                uint32_t ret_pc = fr->ret_pc;
                depth--;
                stack_push(&st, rv);
                frames[depth - 1u].pc = ret_pc;
                break;
            }
            default:
                panic_type(line, col, "未知指令(工件非法)");
        }

        if (st.sp > STACK_MAX) panic_type(0, 0, "操作数栈超过上限");
    }
}

/* ---------- CLI ---------- */

int main(int argc, char **argv) {
#ifdef _WIN32
    (void)_setmode(_fileno(stdout), _O_BINARY);
    (void)_setmode(_fileno(stderr), _O_BINARY);
#endif
    if (argc == 2 && strcmp(argv[1], "--version") == 0) {
        write_cstr(stdout, "mingrt 0.1.0-prototype (artifact ming-native-artifact/1, runtime M1)\n");
        return 0;
    }
    if (argc == 2 && (strcmp(argv[1], "--help") == 0 || strcmp(argv[1], "-h") == 0)) {
        write_cstr(stdout, "usage: mingrt <artifact.mingc>\n");
        return 0;
    }
    if (argc != 2) {
        if (argc > 2) usage_error("too many arguments (expected exactly one artifact path)");
        usage_error("missing artifact path");
    }
    if (argv[1][0] == '-' && argv[1][1] == '-') {
        usage_error("unknown option (expected an artifact path)");
    }
    Artifact art;
    load_artifact(argv[1], &art);
    int code = run(&art);
    free_artifact(&art);
    return code;
}
