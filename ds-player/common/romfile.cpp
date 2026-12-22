#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include "main.h"
#include "romfile.h"
#include "gbs.h"
#include "console.h"
#include "inputhelper.h"
#include "gameboy.h"
#include "cheats.h"
#include "error.h"
#include "io.h"

#ifdef EMBEDDED_ROM
#include "rom_gb.h"
#endif


#ifdef DS
extern bool __dsimode;

#define DSI_MAX_BANKS 512 // 8 megabytes
#define DS_MAX_BANKS 32 // 2 megabytes
#endif

RomFile::RomFile(const char* f, bool halfMemory) {
    romFile=NULL;
    maxLoadedRomBanks = 0;

    strcpy(filename, f);

    strcpy(basename, filename);
    *(strrchr(basename, '.')) = '\0';

    if (halfMemory)
        halfMemoryMode();
    else
        fullMemoryMode();

    u8 cgbFlag = getCgbFlag();

    int nameLength = 16;
    if (cgbFlag == 0x80 || cgbFlag == 0xc0)
        nameLength = 15;
    for (int i=0; i<nameLength; i++) 
        romTitle[i] = (char)romSlot0[i+0x134];
    romTitle[nameLength] = '\0';

    if (gbsMode) {
        MBC = MBC5;
    }
    else {
        switch (getMapper()) {
            case 0: case 8: case 9:
                MBC = MBC0; 
                break;
            case 1: case 2: case 3:
                MBC = MBC1;
                break;
            case 5: case 6:
                MBC = MBC2;
                break;
                //case 0xb: case 0xc: case 0xd:
                //MBC = MMM01;
                //break;
            case 0xf: case 0x10: case 0x11: case 0x12: case 0x13:
                MBC = MBC3;
                break;
                //case 0x15: case 0x16: case 0x17:
                //MBC = MBC4;
                //break;
            case 0x19: case 0x1a: case 0x1b: 
                MBC = MBC5;
                break;
            case 0x1c: case 0x1d: case 0x1e: // MBC5 with rumble
                MBC = MBC5;
                break;
            case 0x22:
                MBC = MBC7;
                break;
            case 0xea: /* Hack for SONIC5 */
                MBC = MBC1;
                break;
            case 0xfc:  /* Game Boy Camera */
                MBC = MBC_POCKET_CAM;
                break;
            case 0xfe:
                MBC = HUC3;
                break;
            case 0xff:
                MBC = HUC1;
                break;
            default:
                printLog("Unsupported MBC %02x\n", getMapper());
                MBC = MBC5;
                break;
        }

    } // !gbsMode

    // Check number of ram banks
    if (gbsMode)
        numRamBanks = 1;
    else {
        // Get the game's external memory size and allocate the memory
        switch(getRamSize())
        {
            case 0:
                numRamBanks = 0;
                break;
            case 1: // Technically 2 kilobytes
            case 2:
                numRamBanks = 1;
                break;
            case 3:
                numRamBanks = 4;
                break;
            case 4:
                numRamBanks = 16;
                break;
            case 5:
                numRamBanks = 8;
                break;
            default:
                printLog("Invalid RAM bank number: %x\nDefaulting to 4 banks\n", getRamSize());
                numRamBanks = 4;
                break;
        }
        if (getMBC() == MBC2)
            numRamBanks = 1;
        else if (getMBC() == MBC7) // Probably not correct behaviour
            numRamBanks = 1;
        else if (getMBC() == MBC_POCKET_CAM) // 16 x 8KByte
            numRamBanks = 16;
    }
}

RomFile::~RomFile() {
    if (romFile != NULL)
        file_close(romFile);
}


void RomFile::loadRomBank(int romBank) {
    if (bankSlotIDs[romBank] != -1) {
        romSlot1 = romBankSlots+bankSlotIDs[romBank]*0x4000;
        return;
    }
    int bankToUnload = lastBanksUsed.back();
    lastBanksUsed.pop_back();
    int slot = bankSlotIDs[bankToUnload];
    bankSlotIDs[bankToUnload] = -1;
    bankSlotIDs[romBank] = slot;

    file_seek(romFile, 0x4000*romBank, SEEK_SET);
    file_read(romBankSlots+slot*0x4000, 1, 0x4000, romFile);

    lastBanksUsed.insert(lastBanksUsed.begin(), romBank);

    gameboy->getCheatEngine()->applyGGCheatsToBank(romBank);

    romSlot1 = romBankSlots+slot*0x4000;
}

bool RomFile::isRomBankLoaded(int bank) {
    return bankSlotIDs[bank] != -1;
}
u8* RomFile::getRomBank(int bank) {
    if (!isRomBankLoaded(bank))
        return 0;
    return romBankSlots+bankSlotIDs[bank]*0x4000;
}

const char* RomFile::getBasename() {
    return basename;
}

const char* RomFile::getFilename() {
    return filename;
}


void RomFile::loadBios(const char* filename) {
    FileHandle* file;

    if (biosExists)
        goto load;

    file = file_open(filename, "rb");
    biosExists = file != NULL;
    if (biosExists) {
        file_read(bios, 1, 0x900, file);
        file_close(file);
    }
    else
        return;
load:
    // Little hack to preserve "quickread" from gbcpu.cpp.
    for (int i=0x100; i<0x150; i++)
        bios[i] = romSlot0[i];

}

char* RomFile::getRomTitle() {
    return romTitle;
}

void RomFile::halfMemoryMode() {
    int _maxLoadedRomBanks;
#ifdef DS
    if (__dsimode)
        _maxLoadedRomBanks = DSI_MAX_BANKS;
    else
        _maxLoadedRomBanks = DS_MAX_BANKS;

    _maxLoadedRomBanks >>= 1;

#else
    _maxLoadedRomBanks = 512;
#endif

    if (maxLoadedRomBanks == _maxLoadedRomBanks)
        return;

    maxLoadedRomBanks = _maxLoadedRomBanks;
    loadBanks();
}

void RomFile::fullMemoryMode() {
    int _maxLoadedRomBanks;
#ifdef DS
    if (__dsimode)
        _maxLoadedRomBanks = DSI_MAX_BANKS;
    else
        _maxLoadedRomBanks = DS_MAX_BANKS;

#else
    _maxLoadedRomBanks = 512;
#endif

    if (maxLoadedRomBanks == _maxLoadedRomBanks)
        return;

    maxLoadedRomBanks = _maxLoadedRomBanks;
    loadBanks();
}


// The packer writes the game here, after a small header: "KGBR", then its size.
#define GAME_HEADER ((vu32*)0x0217fff0)
#define GAME_DATA ((u8*)0x02180000)

void RomFile::loadBanks() {
    gbsMode = false;
    if (GAME_HEADER[0] != 0x5242474b)
        fatalerr("There is no game in this file.");
    numRomBanks = (GAME_HEADER[1]+0x3fff)/0x4000;
    int n=1;
    while (n < numRomBanks) n*=2;
    numRomBanks = n;
    numLoadedRomBanks = numRomBanks;
    for (int i=0; i<numRomBanks; i++)
        bankSlotIDs[i] = i;
    romBankSlots = GAME_DATA;
    romSlot0 = romBankSlots;
    romSlot1 = romBankSlots + 0x4000;
}
