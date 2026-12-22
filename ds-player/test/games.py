"""Small Game Boy programs written for these tests. No game code or art from anyone else."""


class Code(bytearray):
    def op(self, *values):
        self.extend(values)

    def write(self, address, value):
        self.op(0x3E, value, 0xEA, address & 255, address >> 8)

    def copy(self, source, target):
        self.op(0xFA, source & 255, source >> 8, 0xEA, target & 255, target >> 8)


def cartridge(code, title, mapper, ram=0, size=0x8000, color=False):
    rom = bytearray(size)
    rom[0x100:0x104] = b"\0\xc3\x50\x01"
    rom[0x150 : 0x150 + len(code)] = code
    rom[0x134 : 0x134 + len(title)] = title
    rom[0x143] = 0x80 if color else 0
    rom[0x147], rom[0x149] = mapper, ram
    while (0x8000 << rom[0x148]) < size:
        rom[0x148] += 1
    check = 0
    for value in rom[0x134:0x14D]:
        check = (check - value - 1) & 255
    rom[0x14D] = check
    return rom


def saves(mapper, ram, banks):
    """Each start adds 1 to a counter in every save bank and writes the bank's number beside it.

    With a clock, the first start sets it to 05:00 and later starts copy it into the save.
    """
    c = Code()
    c.op(0xF3, 0x31, 0xFE, 0xFF)
    c.write(0, 10)
    if mapper == 0x10:
        c.write(0x4000, 0)
        c.op(0xFA, 0x10, 0xA0, 0xFE, 0xFF, 0x20, 0)
        jump = len(c)
        for register, value in ((8, 0), (9, 0), (10, 5), (11, 0), (12, 0)):
            c.write(0x4000, register)
            c.write(0xA000, value)
        c[jump - 1] = len(c) - jump
        c.write(0x6000, 0)
        c.write(0x6000, 1)
        for register in (8, 9, 10, 11):
            c.write(0x4000, register)
            c.copy(0xA000, 0xC000 + register)
        c.write(0x4000, 0)
        for register in (8, 9, 10, 11):
            c.copy(0xC000 + register, 0xA018 + register)
    for bank in range(banks):
        c.write(0x4000, bank)
        c.op(0x21, 0x10, 0xA0, 0x34)
        c.write(0xA011, bank)
        c.write(0xBFFF, 0x50 + bank)
    c.op(0x18, 0xFE)
    return cartridge(c, b"KGB SAVES", mapper, ram)


def picture(size, color=False):
    """Draws tiles stored in the last bank, so a picture proves bank switching. Holding A inverts it."""
    c = Code()
    banks = size // 0x4000
    c.op(0xF3, 0x31, 0xFE, 0xFF)
    c.op(0xF0, 0x44, 0xFE, 0x90, 0x20, 0xFA)  # Wait for the end of the picture
    c.write(0xFF40, 0)
    if banks > 2:
        c.write(0x2000, banks - 1)
    for source, target, length in ((0x4000, 0x8000, 0x100), (0x4400, 0x9800, 0x400)):
        c.op(0x21, source & 255, source >> 8, 0x11, target & 255, target >> 8, 0x01, length & 255, length >> 8)
        c.op(0x2A, 0x12, 0x13, 0x0B, 0x78, 0xB1, 0x20, 0xF8)
    if color:
        c.write(0xFF68, 0x80)
        for value in (0x7FFF, 0x001F, 0x03E0, 0x7C00):
            c.write(0xFF69, value & 255)
            c.write(0xFF69, value >> 8)
    c.write(0xFF47, 0xE4)
    c.write(0xFF40, 0x91)
    loop = len(c)
    c.write(0xFF00, 0x10)
    c.op(0xF0, 0x00, 0xF0, 0x00, 0xCB, 0x47, 0x28, 7)
    c.write(0xFF47, 0xE4)
    c.op(0x18, (loop - len(c) - 2) & 255)
    c.write(0xFF47, 0x1B)
    c.op(0x18, (loop - len(c) - 2) & 255)
    rom = cartridge(c, b"KGB PICTURE", 0x19 if banks > 2 else 0, size=size, color=color)
    start = size - 0x4000
    for tile in range(4):
        rom[start + tile * 16 : start + tile * 16 + 16] = bytes([255 * (tile & 1), 255 * (tile >> 1)]) * 8
    for y in range(32):
        for x in range(32):
            rom[start + 0x400 + y * 32 + x] = (x + y) & 3
    return rom
