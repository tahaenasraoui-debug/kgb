// In-game saves for a program that carries its own game.
// SD card first (flashcarts, DSi loaders), then the cartridge save chip (DS emulators).
#include <fat.h>
#include <nds/arm9/dldi.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include "save.h"
#include "console.h"
#include "menu.h"

#define GAME_HEADER ((vu32*)0x0217fff0)
#define GAME_HEADER_ROM_OFFSET (0x4000 + 0x17fff0)

static SavePlace place = SAVE_NOWHERE;
static char basePath[200] = "game";
static FILE* file;
static int chipType;
static u32 chipSize;

// ---- Cartridge chip ----

// The hold bit (0x40) must drop before the last byte, as games do. Emulators watch for that
// to know the save changed, so ending a transfer any other way can lose it.
static void spiBegin() { REG_AUXSPICNT = 0xA040; }
static u8 spi(u8 value, bool last = false) {
    if (last) REG_AUXSPICNT = 0xA000;
    REG_AUXSPIDATA = value;
    while (REG_AUXSPICNT & 0x80);
    u8 result = REG_AUXSPIDATA;
    if (last) REG_AUXSPICNT = 0;
    return result;
}
static void spiAddress(u8 command, u32 address) {
    spi(command);
    if (chipType == 3) spi(address >> 16);
    spi(address >> 8);
    spi(address);
}
static bool chipReady() {
    for (int i=0; i<200000; i++) {
        spiBegin(); spi(5);
        if (!(spi(0, true) & 1)) return true;
    }
    return false;
}
static void chipRead(u32 address, u8* data, u32 length) {
    spiBegin(); spiAddress(3, address);
    while (length--) *data++ = spi(0, length == 0);
}
static bool chipSame(u32 address, const u8* data, u32 length) {
    bool same = true;
    spiBegin(); spiAddress(3, address);
    while (length--) same &= spi(0, length == 0) == *data++;
    return same;
}
// EEPROM pages are 32 bytes. Flash pages are 256, and command 0x0A erases the page as it writes.
static bool chipWrite(u32 address, const u8* data, u32 length) {
    const u32 page = chipType == 3 ? 256 : 32;
    while (length) {
        u32 n = page - address % page;
        if (n > length) n = length;
        if (!chipSame(address, data, n)) {
            spiBegin(); spi(6, true); // Allow one write
            spiBegin(); spiAddress(chipType == 3 ? 0x0A : 2, address);
            for (u32 i=0; i<n; i++) spi(data[i], i == n-1);
            if (!chipReady() || !chipSame(address, data, n)) return false;
        }
        address += n; data += n; length -= n;
    }
    return true;
}

// Someone else's cartridge may be in the slot, and writing to it would destroy its save.
// Only a cartridge that contains this very game may be written.
static bool cartridgeIsThisGame() {
    static u32 block[128];
    memset(block, 0, sizeof(block));
    cardParamCommand(0xB7, GAME_HEADER_ROM_OFFSET & ~511,
        0x00586000 | CARD_ACTIVATE | CARD_nRESET | CARD_BLK_SIZE(1), block, 128);
    for (int i=0; i<4; i++)
        if (block[(GAME_HEADER_ROM_OFFSET & 511)/4 + i] != GAME_HEADER[i]) return false;
    return true;
}

// A smaller chip repeats its contents, so a change at 0 shows up again at its size.
static u32 eepromSize() {
    static const u32 sizes[] = {0x2000, 0x4000, 0x8000};
    u32 first, flipped, before[3], now;
    chipRead(0, (u8*)&first, 4);
    for (int i=0; i<3; i++) chipRead(sizes[i], (u8*)&before[i], 4);
    if (before[0] != first && before[1] != first && before[2] != first) return 0x10000;
    flipped = ~first;
    u32 size = 0x10000;
    if (!chipWrite(0, (u8*)&flipped, 4)) size = 0;
    for (int i=0; i<3 && size == 0x10000; i++) {
        chipRead(sizes[i], (u8*)&now, 4);
        if (before[i] == first && now == flipped) size = sizes[i];
    }
    if (!chipWrite(0, (u8*)&first, 4)) size = 0;
    return size;
}

static bool chipInit() {
    sysSetCardOwner(BUS_OWNER_ARM9);
#ifdef KGB_TEST_OTHER_CARTRIDGE
    GAME_HEADER[2] ^= 1; // Makes the cartridge look like a different game.
#endif
    if (!cartridgeIsThisGame()) return false;
    // The packer can name the chip, because some emulators do not identify theirs.
    if (GAME_HEADER[3] == 3) { chipType = 3; chipSize = 256*1024; return true; }
    chipType = cardEepromGetType();
    if (chipType == 3) chipSize = cardEepromGetSize();
    else if (chipType == 2 || chipType == 0) { chipType = 2; chipSize = eepromSize(); }
    return chipSize != 0;
}

// ---- Shared ----

bool saveWarningShown = false;
void saveWarn(const char* text) {
    saveWarningShown = true;
    updateScreens(true);
    swiWaitForVBlank(); // Setting up the screen clears it
    clearConsole();
    iprintf("%s", text);
}

static void setBasePath(int argc, char** argv) {
    // Loaders that tell us our own path get a save beside the file.
    if (argc > 0 && argv && argv[0] && strchr(argv[0], ':') && strlen(argv[0]) < sizeof(basePath)-8) {
        strcpy(basePath, argv[0]);
        char* dot = strrchr(basePath, '.');
        char* slash = strrchr(basePath, '/');
        if (dot && dot > slash) *dot = '\0';
        FILE* self = fopen(argv[0], "rb");
        if (self) { fclose(self); return; }
    }
    // Otherwise name it after the game. The checksum keeps two hacks of one game apart.
    char title[12]; int n = 0;
    const u8* rom = (const u8*)0x02180000;
    for (int i=0; i<11; i++) {
        u8 c = rom[0x134+i];
        if ((c>='A' && c<='Z') || (c>='a' && c<='z') || (c>='0' && c<='9')) title[n++] = c;
    }
    title[n] = '\0';
    siprintf(basePath, "/%s-%08X", n ? title : "GAME", (unsigned)GAME_HEADER[2]);
}

void saveInit(int argc, char** argv) {
    // Only the driver slot that loaders fill in. libfat's own startup also tries DSi code we do not ship.
    if (fatMountSimple("fat", dldiGetInternal())) {
        chdir("fat:/");
        place = SAVE_SD;
        setBasePath(argc, argv);
    }
    else if (chipInit()) place = SAVE_CARD;
}
const char* saveBasePath() { return basePath; }
SavePlace savePlace() { return place; }
bool saveFits(u32 size) { return place == SAVE_SD || (place == SAVE_CARD && size <= chipSize); }

static bool openFile(bool create) {
    if (file) return true;
    char path[210];
    siprintf(path, "%s.sav", basePath);
    file = fopen(path, "r+b");
    if (!file && create) file = fopen(path, "w+b");
    return file != NULL;
}
bool saveRead(u32 offset, void* data, u32 length) {
    if (place == SAVE_CARD) { chipRead(offset, (u8*)data, length); return true; }
    if (place != SAVE_SD || !openFile(false)) return false;
    if (fseek(file, offset, SEEK_SET) == 0 && fread(data, 1, length, file) == length) return true;
    // A short file is fine. A read error is not: never overwrite a save we could not read.
    if (ferror(file)) place = SAVE_NOWHERE;
    return false;
}
bool saveWrite(u32 offset, const void* data, u32 length) {
    if (place == SAVE_CARD) return chipWrite(offset, (const u8*)data, length);
    if (place != SAVE_SD || !openFile(true)) return false;
    return fseek(file, offset, SEEK_SET) == 0 && fwrite(data, 1, length, file) == length;
}
bool saveCommit() {
    if (place == SAVE_CARD) return true;
    return file && fflush(file) == 0 && fsync(fileno(file)) == 0;
}
