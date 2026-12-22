"""A 256 KB FAT12 disk image for the SD card tests, with other files on it that must survive."""
import struct


# 512 sectors: 1 boot, 2 FATs of 2, 4 for the root folder, then 1 sector per cluster.
KEEP = bytes(i * 7 & 255 for i in range(3000))
GAME = b"x" * 600


class Disk:
    def __init__(self, data=None):
        if data:
            self.d = bytearray(data)
            return
        self.d = b = bytearray(512 * 512)
        b[0:11] = b"\xeb\x3c\x90KGBTEST "
        struct.pack_into("<HBHBHHBHHHII", b, 11, 512, 1, 1, 2, 64, 512, 0xF8, 2, 1, 1, 0, 0)
        b[38] = 0x29
        b[43:54], b[54:62], b[510:512] = b"KGB TEST   ", b"FAT12   ", b"\x55\xaa"
        self.set(0, 0xFF8)
        self.set(1, 0xFFF)

    def get(self, cluster):
        at = 512 + cluster * 3 // 2
        value = self.d[at] | self.d[at + 1] << 8
        return value >> 4 if cluster & 1 else value & 0xFFF

    def set(self, cluster, value):
        for fat in (512, 1536):
            at = fat + cluster * 3 // 2
            old = self.d[at] | self.d[at + 1] << 8
            new = (old & 0xF | value << 4) if cluster & 1 else (old & 0xF000 | value)
            self.d[at], self.d[at + 1] = new & 255, new >> 8

    def add(self, data):
        count = max(1, (len(data) + 511) // 512)
        free = [c for c in range(2, 505) if self.get(c) == 0][:count]
        assert len(free) == count, "the test disk is full"
        for i, cluster in enumerate(free):
            self.set(cluster, free[i + 1] if i + 1 < count else 0xFFF)
            at = (7 + cluster) * 512
            self.d[at : at + 512] = data[i * 512 : i * 512 + 512].ljust(512, b"\0")
        return free[0]

    def chain(self, cluster):
        out = []
        while 2 <= cluster < 0xFF0:
            assert cluster not in out, "a file loops back on itself"
            out.append(cluster)
            cluster = self.get(cluster)
        return out

    def files(self, folder=None, path="/"):
        """{path: (contents, clusters)}"""
        found, long_name = {}, ""
        sectors = [(5 + i) * 512 for i in range(4)] if folder is None else [(7 + c) * 512 for c in self.chain(folder)]
        for sector in sectors:
            for at in range(sector, sector + 512, 32):
                r = self.d[at : at + 32]
                if r[0] in (0, 0xE5):
                    long_name = ""
                    continue
                if r[11] == 15:
                    part = (r[1:11] + r[14:26] + r[28:32]).decode("utf-16le")
                    long_name = part.split("\0")[0].replace("\uffff", "") + long_name
                    continue
                short, kind = r[:8].decode().strip(), r[8:11].decode().strip()
                name, long_name = long_name or short + ("." + kind if kind else ""), ""
                if name in (".", "..") or r[11] & 8:
                    continue
                cluster, size = struct.unpack_from("<HI", r, 26)
                if r[11] & 16:
                    found.update(self.files(cluster, path + name + "/"))
                else:
                    chain = self.chain(cluster)
                    found[path + name] = (b"".join(bytes(self.d[(7 + c) * 512 : (8 + c) * 512]) for c in chain)[:size], chain)
        return found


def entry(name, attributes, cluster, size):
    return name + bytes([attributes]) + bytes(14) + struct.pack("<HI", cluster, size)


def make(path, save=None, fill=0):
    disk = Disk()
    folder = entry(b".          ", 16, 0, 0) + entry(b"..         ", 16, 0, 0)
    root = entry(b"KEEP    BIN", 32, disk.add(KEEP), len(KEEP))
    folder += entry(b"GAME    NDS", 32, disk.add(GAME), len(GAME))
    if save:
        folder += entry(b"GAME    SAV", 32, disk.add(save), len(save))
    root += entry(b"GAMES      ", 16, disk.add(folder), 0)
    if fill:
        root += entry(b"FULL    BIN", 32, disk.add(b"f" * fill), fill)
    disk.d[2560 : 2560 + len(root)] = root
    with open(path, "wb") as f:
        f.write(disk.d)


def read(path):
    """Checks that the disk is sound and the other files are unchanged, then returns {path: save}."""
    with open(path, "rb") as f:
        files = Disk(f.read()).files()
    assert files["/KEEP.BIN"][0] == KEEP and files["/GAMES/GAME.NDS"][0] == GAME, "another file changed"
    clusters = [c for _, chain in files.values() for c in chain]
    assert len(clusters) == len(set(clusters)), "two files share space"
    return {name: data for name, (data, _) in files.items() if name.upper().endswith(".SAV")}
