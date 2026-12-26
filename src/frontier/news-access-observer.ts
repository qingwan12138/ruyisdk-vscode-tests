// Linux's inotify interface is available without privilege or Python packages.
// It does not carry the PID of the reader. The parent supplies only relative
// cache labels and file identities on stdin. This child never opens an article.
export const observer = String.raw`
import ctypes, json, os, select, stat, struct, sys, time

ACCESS, MODIFY, ATTRIB, WRITE, OPEN = 1, 2, 4, 8, 32
FROM, TO, CREATE, DELETE, DELETE_SELF, MOVE_SELF = 64, 128, 256, 512, 1024, 2048
UNMOUNT, OVERFLOW, IGNORED = 8192, 16384, 32768
ONLYDIR, NOFOLLOW, ISDIR = 0x01000000, 0x02000000, 0x40000000
CHANGED = MODIFY | ATTRIB | WRITE | FROM | TO | CREATE | DELETE | DELETE_SELF | MOVE_SELF
HEADER = struct.Struct("=iIII")
seq = 0

class Problem(Exception):
    pass

def emit(kind, **data):
    global seq
    print(json.dumps(dict(seq=seq, at=time.time_ns() // 1000000, kind=kind, **data)), flush=True)
    seq += 1

def decode(data, watches, names):
    offset = 0
    while offset < len(data):
        if offset + HEADER.size > len(data):
            raise Problem("short-header")
        wd, mask, _, size = HEADER.unpack_from(data, offset)
        offset += HEADER.size
        if offset + size > len(data):
            raise Problem("short-name")
        name = data[offset:offset+size].split(b'\0', 1)[0]
        offset += size
        if mask & OVERFLOW:
            raise Problem("overflow")
        if mask & (IGNORED | UNMOUNT) or wd not in watches:
            raise Problem("watch-lost")
        if mask & CHANGED:
            raise Problem("replaced")
        slot = watches[wd]
        if slot == "ancestor":
            raise Problem("unexpected-ancestor-event")
        if slot in ("A", "B"):
            if not name or mask & ISDIR or not name.endswith(b".md"):
                continue
            slot = names.get((slot, name), slot + ".other")
            via = "directory"
        else:
            if name or mask & ISDIR:
                raise Problem("unexpected-file-event")
            via = "file"
        if not (mask & (OPEN | ACCESS)):
            raise Problem("unknown-mask")
        for bit, kind in ((OPEN, "open"), (ACCESS, "access")):
            if mask & bit:
                emit(kind, slot=slot, via=via)

def main():
    items = json.loads(sys.stdin.buffer.readline())
    cwd = os.getcwd()
    if os.getuid() == 0 or not cwd.endswith("/home") or len(items) != 6:
        raise Problem("invalid-scope")
    libc = ctypes.CDLL(None, use_errno=True)
    init = libc.inotify_init1
    init.argtypes, init.restype = [ctypes.c_int], ctypes.c_int
    add = libc.inotify_add_watch
    add.argtypes, add.restype = [ctypes.c_int, ctypes.c_char_p, ctypes.c_uint32], ctypes.c_int
    fd = init(os.O_NONBLOCK | os.O_CLOEXEC)
    if fd < 0:
        raise Problem("init")
    watches, names = {}, {}
    def watch(path, slot, mask):
        wd = add(fd, os.fsencode(path), mask | NOFOLLOW)
        if wd < 0 or wd in watches:
            raise Problem("watch")
        watches[wd] = slot
    def pins():
        result = []
        for item in items:
            path, slot = item["path"], item["slot"]
            if os.path.realpath(path) != cwd + "/" + path:
                raise Problem("unexpected-path")
            s = os.lstat(path)
            directory = slot in ("A", "B")
            if s.st_uid != os.getuid() or not (stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode) and s.st_nlink==1):
                raise Problem("identity")
            pin = dict(slot=slot, dev=str(s.st_dev), ino=str(s.st_ino))
            if pin != item["pin"]:
                raise Problem("replaced")
            result.append(pin)
        return result
    def drain():
        while True:
            try:
                data = os.read(fd, 65536)
            except BlockingIOError:
                return
            if not data:
                raise Problem("eof")
            decode(data, watches, names)

    try:
        pins()
        for item in items:
            slot, path = item["slot"], item["path"]
            if slot in ("A", "B"):
                parent = os.path.dirname(path)
                while parent:
                    watch(parent, "ancestor", ONLYDIR | MOVE_SELF | DELETE_SELF)
                    parent = os.path.dirname(parent)
                watch(path, slot, ONLYDIR | ACCESS | OPEN | CHANGED)
            else:
                names[(slot[0], os.fsencode(os.path.basename(path)))] = slot
                watch(path, slot, ACCESS | OPEN | CHANGED)
        emit("ready", pins=pins())
        switched = False
        while True:
            r, _, _ = select.select([fd, 0], [], [], 180)
            if not r:
                raise Problem("timeout")
            drain()
            if 0 not in r:
                continue
            cmd = sys.stdin.buffer.readline().strip()
            current = pins()
            drain()
            if cmd == b"translation" and not switched:
                switched = True
                emit("translation")
            elif cmd == b"stop":
                emit("stop", pins=current)
                return
            else:
                raise Problem("unexpected-control")
    finally:
        os.close(fd)

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        emit("error", reason=str(exc) if isinstance(exc, Problem) else type(exc).__name__)
        sys.exit(2)
`;
