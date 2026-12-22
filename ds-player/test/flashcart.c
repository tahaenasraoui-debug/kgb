// Test-only flashcart driver: a disk kept in the emulated cartridge's 256 KB flash chip.
typedef unsigned u32;
typedef unsigned char u8;
typedef volatile unsigned short v16;
#define SPICNT (*(v16*)0x040001A0)
#define SPIDATA (*(v16*)0x040001A2)
#define EXMEMCNT (*(v16*)0x04000204)

static u8 spi(u8 value, int last) {
    if (last) SPICNT = 0xA000;
    SPIDATA = value;
    while (SPICNT & 0x80);
    u8 result = SPIDATA;
    if (last) SPICNT = 0;
    return result;
}
static void begin(u8 command, u32 address) {
    SPICNT = 0xA040;
    spi(command, 0); spi(address >> 16, 0); spi(address >> 8, 0); spi(address, 0);
}
int disk_start(void) { EXMEMCNT &= ~(1 << 11); return 1; }
int disk_yes(void) { return 1; }
int disk_read(u32 sector, u32 count, u8* data) {
    if (sector + count > 512) return 0;
    count *= 512;
    begin(3, sector * 512);
    while (count--) *data++ = spi(0, count == 0);
    return 1;
}
int disk_write(u32 sector, u32 count, const u8* data) {
    if (sector + count > 512) return 0;
    for (u32 page = 0; page < count * 2; page++) {
        SPICNT = 0xA040; spi(6, 1);
        begin(0x0A, sector * 512 + page * 256);
        for (int i = 0; i < 256; i++) spi(*data++, i == 255);
        do { SPICNT = 0xA040; spi(5, 0); } while (spi(0, 1) & 1);
    }
    return 1;
}
