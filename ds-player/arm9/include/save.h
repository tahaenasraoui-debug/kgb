#pragma once
#include <nds.h>

// Where this copy of the program can keep in-game saves.
enum SavePlace { SAVE_NOWHERE = 0, SAVE_SD, SAVE_CARD };

// Finds the storage. Call once at startup, before the game is loaded.
void saveInit(int argc, char** argv);
// Path without extension, used for the save and for save states.
const char* saveBasePath();
SavePlace savePlace();
// Both cover `length` bytes from `offset` of the save. They return false if the storage failed.
bool saveRead(u32 offset, void* data, u32 length);
bool saveWrite(u32 offset, const void* data, u32 length);
// Finishes a group of writes.
bool saveCommit();
// Turns the bottom screen on with a warning.
extern bool saveWarningShown;
void saveWarn(const char* text);
// True if a save of this size fits.
bool saveFits(u32 size);
