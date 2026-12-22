#include <nds.h>
#include "nifi.h"
volatile int linkReceivedData=-1, linkSendData, nifiSendid;
volatile bool transferWaiting, receivedPacket;
bool nifiEnabled;
void enableNifi(){} void disableNifi(){} void nifiStop(){} void nifiInterLinkMenu(){}
int nifiSendPacket(u8,u8*,u32,bool){return 0;}
bool nifiIsHost(){return false;} bool nifiIsClient(){return false;} bool nifiIsLinked(){return false;}
void nifiPause(){} void nifiUnpause(){} void nifiUpdateInput(){}
