#ifndef PORT_PROF_SAMPLER_H
#define PORT_PROF_SAMPLER_H
void port_prof_start(void);   // no-op unless SIMGOLF_PROF=<file> is set (native only)
#endif
void port_instr_start(void); void port_instr_poll(void);
