#include <nds.h>
#include <dirent.h>
#include <unistd.h>
#include <stdio.h>
#include <stdarg.h>
#include <time.h>
//#include <iostream>
//#include <string>
#include "gbgfx.h"
#include "inputhelper.h"
#include "filechooser.h"
#include "timer.h"
#include "soundengine.h"
#include "gameboy.h"
#include "main.h"
#include "console.h"
#include "nifi.h"
#include "save.h"
#include "cheats.h"
#include "gbs.h"
#include "common.h"
#include "romfile.h"
#include "menu.h"
#include "gbmanager.h"
#include "config.h"

void updateVBlank();

volatile SharedData* sharedData;
volatile SharedData* dummySharedData;

// This is used to signal sleep mode starting or ending.
void fifoValue32Handler(u32 value, void* user_data) {
    static u8 scalingWasOn;
    static bool soundWasDisabled;
    static bool wasPaused;
    switch(value) {
        case FIFOMSG_LID_CLOSED:
            // Entering sleep mode
            scalingWasOn = sharedData->scalingOn;
            soundWasDisabled = soundDisabled;
            wasPaused = mgr_isPaused();

            sharedData->scalingOn = 0;
            soundDisabled = true;
            mgr_pause();
            break;
        case FIFOMSG_LID_OPENED:
            // Exiting sleep mode
            sharedData->scalingOn = scalingWasOn;
            soundDisabled = soundWasDisabled;
            if (!wasPaused)
                mgr_unpause();
            // Time isn't incremented properly in sleep mode, compensate here.
            time(&rawTime);
            lastRawTime = rawTime;
            break;
    }
}

extern "C" char* fake_heap_end;

int main(int argc, char* argv[])
{
    fake_heap_end = (char*)0x0217f000; // The game starts right above.
    srand(time(NULL));

    REG_POWERCNT = POWER_ALL & ~(POWER_MATRIX | POWER_3D_CORE); // don't need 3D
    consoleDebugInit(DebugDevice_CONSOLE);
    lcdMainOnTop();

    defaultExceptionHandler();

    time(&rawTime);
    lastRawTime = rawTime;
    timerStart(0, ClockDivider_1024, TIMER_FREQ_1024(1), clockUpdater);


    fifoSetValue32Handler(FIFO_USER_02, fifoValue32Handler, NULL);

    sharedData = (SharedData*)memUncached(malloc(sizeof(SharedData)));
    dummySharedData = (SharedData*)memUncached(malloc(sizeof(SharedData)));
    sharedData->scalingOn = false;
    sharedData->enableSleepMode = true;
    // It might make more sense to use "fifoSendAddress" here.
    // However there may have been something wrong with it in dsi mode.
    fifoSendValue32(FIFO_USER_03, ((u32)sharedData)&0x00ffffff);


    initInput();
#ifdef KGB_TEST_PATH
    static char* testArgs[] = {(char*)KGB_TEST_PATH};
    argc = 1;
    argv = testArgs;
#endif
    saveInit(argc, argv);

    mgr_init(); // Zeroes rawTime, which in-game clocks count from.
    time(&rawTime);
    lastRawTime = rawTime;
    setMenuDefaults();
    readConfigFile();

    lcdMainOnBottom();
    swiWaitForVBlank();
    swiWaitForVBlank();
    // initGFX is called in gameboy->init, but I also call it from here to
    // set up the vblank handler asap.
    initGFX();

    consoleInitialized = false;

    char gamePath[210];
    siprintf(gamePath, "%s.gb", saveBasePath());
    mgr_loadRom(gamePath);
    updateScreens();
    u32 saveSize = gameboy->getNumSramBanks()*0x2000 + (gameboy->saveHasClock() ? sizeof(ClockStruct) : 0);
    if (gameboy->getNumSramBanks() && !saveFits(saveSize))
        saveWarn(savePlace() == SAVE_CARD
            ? "\n This game cannot save here.\n\n Its save is larger than the\n space this emulator gives it.\n Your progress will be lost\n when you close the game.\n"
            : "\n This game cannot save here.\n\n No SD card or save chip was\n found. Your progress will be\n lost when you close the game.\n");

    for (;;) {
        mgr_runFrame();
        mgr_updateVBlank();
    }

    return 0;
}
