#include "port/weather_audio.h"

#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define RATE 44100
#define CHUNK 256

static int checks;

#define CHECK(condition, message) do { \
  checks++; \
  if (!(condition)) { \
    fprintf(stderr, "FAIL weather audio: %s (line %d)\n", message, __LINE__); \
    return 1; \
  } \
} while (0)

typedef struct Metrics {
  double rms;
  double high_rms;
  double low_rms;
  float peak;
  int nonfinite;
} Metrics;

static WeatherState clear_state(void) {
  WeatherState state;
  memset(&state, 0, sizeof state);
  state.enabled = 1;
  state.thunder_age = -1.0;
  state.strike_age = -1.0;
  return state;
}

static void render(float *out, int frames, WeatherState *state, double volume,
                   int active, float master, float effects, int advance_clock,
                   int advance_thunder) {
  for (int offset = 0; offset < frames; offset += CHUNK) {
    int count = frames - offset;
    if (count > CHUNK) count = CHUNK;
    weather_audio_publish(state, volume, active);
    weather_audio_mix(out + (size_t)offset * 2, count, master, effects);
    if (advance_clock) state->seconds += (double)count / RATE;
    if (advance_thunder && state->thunder_age > -0.9)
      state->thunder_age += (double)count / RATE;
    if(advance_thunder&&state->distant_thunder>0)state->distant_age+=(double)count/RATE;
    if (state->strike_age >= 0.0)
      state->strike_age += (double)count / RATE;
  }
}

static Metrics measure(const float *stereo, int frames, int skip_frames) {
  Metrics result = {0};
  float low_l = 0.0f, low_r = 0.0f;
  double sum = 0.0, sum_high = 0.0, sum_low = 0.0;
  int count = 0;
  for (int i = 0; i < frames; i++) {
    float left = stereo[i * 2], right = stereo[i * 2 + 1];
    if (!isfinite(left) || !isfinite(right)) {
      result.nonfinite++;
      continue;
    }
    float peak = fabsf(left) > fabsf(right) ? fabsf(left) : fabsf(right);
    if (peak > result.peak) result.peak = peak;
    if (i < skip_frames) {
      low_l += 0.035f * (left - low_l);
      low_r += 0.035f * (right - low_r);
      continue;
    }
    low_l += 0.035f * (left - low_l);
    low_r += 0.035f * (right - low_r);
    float mono = 0.5f * (left + right);
    float low = 0.5f * (low_l + low_r);
    float high = mono - low;
    sum += (double)mono * mono;
    sum_low += (double)low * low;
    sum_high += (double)high * high;
    count++;
  }
  if (count) {
    result.rms = sqrt(sum / count);
    result.high_rms = sqrt(sum_high / count);
    result.low_rms = sqrt(sum_low / count);
  }
  return result;
}

static void put_u16(FILE *file, uint16_t value) {
  fputc(value & 255, file);
  fputc((value >> 8) & 255, file);
}

static void put_u32(FILE *file, uint32_t value) {
  fputc(value & 255, file);
  fputc((value >> 8) & 255, file);
  fputc((value >> 16) & 255, file);
  fputc((value >> 24) & 255, file);
}

static int write_wav(const char *path, const float *stereo, int frames) {
  FILE *file = fopen(path, "wb");
  if (!file) return 0;
  uint32_t bytes = (uint32_t)frames * 4u;
  fwrite("RIFF", 1, 4, file); put_u32(file, bytes + 36u);
  fwrite("WAVEfmt ", 1, 8, file); put_u32(file, 16u);
  put_u16(file, 1u); put_u16(file, 2u); put_u32(file, RATE);
  put_u32(file, RATE * 4u); put_u16(file, 4u); put_u16(file, 16u);
  fwrite("data", 1, 4, file); put_u32(file, bytes);
  for (int i = 0; i < frames * 2; i++) {
    float sample = stereo[i];
    if (sample > 1.0f) sample = 1.0f;
    if (sample < -1.0f) sample = -1.0f;
    int value = (int)lrintf(sample * 32767.0f);
    put_u16(file, (uint16_t)(int16_t)value);
  }
  int ok = fclose(file) == 0;
  return ok;
}

static int path_join(char *out, size_t size, const char *dir, const char *leaf) {
  int n = snprintf(out, size, "%s/%s", dir, leaf);
  return n > 0 && (size_t)n < size;
}

static int test_silence_and_gains(void) {
  const int frames = RATE;
  float *buffer = (float *)calloc((size_t)frames * 2, sizeof(float));
  CHECK(buffer != NULL, "allocate gain-test buffer");
  WeatherState state = clear_state();
  state.rain = 1.0;
  weather_audio_reset();
  render(buffer, frames, &state, 0.5, 0, 1.0f, 1.0f, 1, 0);
  Metrics muted = measure(buffer, frames, 0);
  CHECK(muted.rms == 0.0 && muted.peak == 0.0f, "inactive course stays silent");

  weather_audio_reset();
  memset(buffer, 0, (size_t)frames * 2 * sizeof(float));
  state = clear_state();
  state.rain = 1.0;
  render(buffer, frames, &state, 0.0, 1, 1.0f, 1.0f, 1, 0);
  Metrics zero_volume = measure(buffer, frames, 0);
  CHECK(zero_volume.rms == 0.0 && zero_volume.peak == 0.0f, "zero weather volume stays silent");

  float *full = (float *)calloc((size_t)frames * 2, sizeof(float));
  float *half = (float *)calloc((size_t)frames * 2, sizeof(float));
  CHECK(full && half, "allocate master-gain buffers");
  weather_audio_reset();
  state = clear_state(); state.rain = 0.8; state.wind = 0.3;
  render(full, frames, &state, 0.5, 1, 1.0f, 1.0f, 1, 0);
  Metrics full_gain = measure(full, frames, RATE / 2);
  weather_audio_reset();
  memset(&state, 0, sizeof state);
  state = clear_state(); state.rain = 0.8; state.wind = 0.3;
  render(half, frames, &state, 0.5, 1, 0.5f, 1.0f, 1, 0);
  Metrics half_gain = measure(half, frames, RATE / 2);
  CHECK(full_gain.rms > 0.001, "rain and wind produce a measurable bed");
  CHECK(fabs(half_gain.rms / full_gain.rms - 0.5) < 0.015,
        "master gain scales weather exactly once");
  free(full); free(half); free(buffer);
  return 0;
}

static int test_weather_beds(const char *directory) {
  const int frames = RATE * 4;
  float *rain = (float *)calloc((size_t)frames * 2, sizeof(float));
  float *night = (float *)calloc((size_t)frames * 2, sizeof(float));
  float *wind = (float *)calloc((size_t)frames * 2, sizeof(float));
  CHECK(rain && night && wind, "allocate weather-bed buffers");
  char path[1024];

  WeatherState state = clear_state(); state.rain = 0.85;
  weather_audio_reset();
  render(rain, frames, &state, 0.5, 1, 1.0f, 1.0f, 1, 0);
  Metrics rain_metrics = measure(rain, frames, RATE / 2);
  CHECK(rain_metrics.nonfinite == 0 && rain_metrics.peak < 0.30f,
        "rain samples remain finite and bounded");
  CHECK(rain_metrics.rms > 0.004, "rain bed is present");
  CHECK(path_join(path, sizeof path, directory, "weather-rain.wav") &&
        write_wav(path, rain, frames), "write muted rain analysis WAV");

  state = clear_state(); state.night = 1.0;
  weather_audio_reset();
  render(night, frames, &state, 0.5, 1, 1.0f, 1.0f, 1, 0);
  Metrics night_metrics = measure(night, frames, RATE / 2);
  CHECK(night_metrics.nonfinite == 0 && night_metrics.peak < 0.30f,
        "night samples remain finite and bounded");
  CHECK(night_metrics.rms > 0.00015, "night insects produce a measurable bed");
  CHECK(night_metrics.high_rms / (night_metrics.low_rms + 1e-8) >
        rain_metrics.high_rms / (rain_metrics.low_rms + 1e-8),
        "night insects occupy a higher band than broad rain");
  CHECK(path_join(path, sizeof path, directory, "weather-night.wav") &&
        write_wav(path, night, frames), "write muted night analysis WAV");

  state = clear_state(); state.wind = 1.0; state.wind_x = 0.5;
  weather_audio_reset();
  render(wind, frames, &state, 0.5, 1, 1.0f, 1.0f, 1, 0);
  Metrics wind_metrics = measure(wind, frames, RATE / 2);
  CHECK(wind_metrics.nonfinite == 0 && wind_metrics.rms > 0.001,
        "wind bed remains audible without dominating the weather submix");

  printf("METRICS rain_rms=%.6f night_rms=%.6f night_high_low=%.2f rain_high_low=%.2f wind_rms=%.6f\n",
         rain_metrics.rms, night_metrics.rms,
         night_metrics.high_rms / (night_metrics.low_rms + 1e-8),
         rain_metrics.high_rms / (rain_metrics.low_rms + 1e-8), wind_metrics.rms);
  free(rain); free(night); free(wind);
  return 0;
}

static int render_weather_thunder(float *out, int frames, int pause_after_onset,
                                  int *arrival_frame) {
  weather_audio_reset();
  double seconds = 0.0;
  int arrival = -1;
  int pause_start = -1, pause_end = -1;
  for (int offset = 0; offset < frames; offset += CHUNK) {
    int count = frames - offset;
    if (count > CHUNK) count = CHUNK;
    if (pause_after_onset && arrival >= 0 && pause_start < 0) {
      pause_start = arrival + RATE / 2;
      pause_end = pause_start + RATE / 2;
    }
    int active = !(pause_start >= 0 && offset >= pause_start && offset < pause_end);
    WeatherState state = weather_state_sample(1, 3, 1.0, seconds, 12.0, 0x53474f4cU);
    // Keep the real strike schedule and thunder delay while isolating its sound.
    state.rain = state.storm = state.wind = state.night = 0.0;
    if (arrival < 0 && state.event_id != 0 && state.thunder_age >= 0.0)
      arrival = offset;
    weather_audio_publish(&state, 0.6, active);
    weather_audio_mix(out + (size_t)offset * 2, count, 1.0f, 1.0f);
    if (active) seconds += (double)count / RATE;
  }
  *arrival_frame = arrival;
  return arrival >= 0;
}

static int test_thunder(const char *directory) {
  const int frames = RATE * 15;
  float *a = (float *)calloc((size_t)frames * 2, sizeof(float));
  float *b = (float *)calloc((size_t)frames * 2, sizeof(float));
  float *paused = (float *)calloc((size_t)frames * 2, sizeof(float));
  CHECK(a && b && paused, "allocate thunder buffers");
  int onset_a = -1, onset_b = -1, onset_paused = -1;
  CHECK(render_weather_thunder(a, frames, 0, &onset_a), "render shared delayed thunder event");
  CHECK(render_weather_thunder(b, frames, 0, &onset_b), "repeat shared delayed thunder event");
  CHECK(onset_a == onset_b, "shared strike schedule has a deterministic thunder arrival");
  CHECK(memcmp(a, b, (size_t)frames * 2 * sizeof(float)) == 0,
        "same event id renders deterministic thunder");

  Metrics before = measure(a, onset_a, 0);
  CHECK(before.rms == 0.0 && before.peak == 0.0f,
        "no thunder is audible before shared thunder_age reaches zero");
  int early_frames = RATE / 2;
  Metrics early = measure(a + (size_t)onset_a * 2, early_frames, 0);
  Metrics tail = measure(a + (size_t)(onset_a + RATE * 4) * 2, RATE, 0);
  CHECK(early.rms > 0.001, "thunder begins after the shared delayed arrival");
  CHECK(tail.rms < early.rms * 0.55, "thunder decays into a distinct rolling tail");

  CHECK(render_weather_thunder(paused, frames, 1, &onset_paused),
        "render shared thunder across pause and resume");
  CHECK(onset_paused == onset_a, "pausing freezes the shared weather clock");
  Metrics paused_tail = measure(paused + (size_t)(onset_paused + RATE * 5) * 2, RATE, 0);
  CHECK(paused_tail.peak < early.peak * 0.75f,
        "pause and resume do not retrigger the same thunder event");
  char path[1024];
  CHECK(path_join(path, sizeof path, directory, "weather-thunder.wav") &&
        write_wav(path, a, frames), "write muted thunder analysis WAV");
  printf("METRICS thunder_arrival_s=%.3f thunder_early_rms=%.6f thunder_tail_rms=%.6f resumed_tail_peak=%.6f\n",
         (double)onset_a / RATE, early.rms, tail.rms, paused_tail.peak);
  free(a); free(b); free(paused);
  return 0;
}

static int test_delayed_publication_attack(void) {
  const int frames=RATE;
  const double ages[]={0,.04,.12,.24,.35};
  float *reference=calloc((size_t)frames*2,sizeof(float));
  float *late=calloc((size_t)frames*2,sizeof(float));
  CHECK(reference&&late,"allocate late publication regression");
  for(int pass=0;pass<5;pass++) {
    float *out=pass?late:reference;
    memset(out,0,(size_t)frames*2*sizeof(float));
    weather_audio_reset();WeatherState state=clear_state();
    render(out,frames,&state,1,1,1,1,1,0);
    state.event_id=1745640281U;state.thunder_age=-.1;
    float pre[CHUNK*2]={0};render(pre,CHUNK,&state,1,1,1,1,1,0);
    CHECK(measure(pre,CHUNK,0).peak==0,"late-publication cue cannot start before arrival");
    state.thunder_age=ages[pass];
    memset(out,0,(size_t)frames*2*sizeof(float));
    render(out,frames,&state,1,1,1,1,1,1);
    if(pass&&ages[pass]<.25)
      CHECK(memcmp(reference,late,(size_t)frames*2*sizeof(float))==0,
            "normal game publication latency preserves the complete thunder attack");
    if(ages[pass]>=.25)
      CHECK(memcmp(reference,late,(size_t)frames*2*sizeof(float))!=0,
            "genuinely stale thunder retains its tail rather than replaying an attack");
  }
  free(reference);free(late);return 0;
}

static int test_clipping_and_crossfade(void) {
  const int frames = RATE * 2;
  float *buffer = (float *)calloc((size_t)frames * 2, sizeof(float));
  CHECK(buffer != NULL, "allocate crossfade buffer");
  WeatherState state = clear_state(); state.rain = 1.0;
  weather_audio_reset();
  render(buffer, RATE, &state, 0.5, 1, 1.0f, 1.0f, 1, 0);
  float before_l = buffer[(RATE - 1) * 2];
  float before_r = buffer[(RATE - 1) * 2 + 1];
  render(buffer + (size_t)RATE * 2, RATE, &state, 0.5, 0, 1.0f, 1.0f, 1, 0);
  float first_l = buffer[RATE * 2];
  float first_r = buffer[RATE * 2 + 1];
  CHECK(fabsf(first_l - before_l) < 0.12f && fabsf(first_r - before_r) < 0.12f,
        "disabling the ambience crossfades without a discontinuity");
  Metrics faded = measure(buffer + (size_t)RATE * 2, RATE, RATE * 8 / 10);
  CHECK(faded.rms < 0.0015, "disabled ambience fades to silence");

  weather_audio_reset();
  state = clear_state(); state.rain = 1.0; state.wind = 1.0;
  for (int i = 0; i < RATE; i += CHUNK) {
    int n = RATE - i; if (n > CHUNK) n = CHUNK;
    for (int j = 0; j < n; j++) {
      buffer[(i + j) * 2] = 0.99f;
      buffer[(i + j) * 2 + 1] = -0.99f;
    }
    render(buffer + (size_t)i * 2, n, &state, 1.0, 1, 1.0f, 1.0f, 1, 0);
  }
  Metrics headroom = measure(buffer, RATE, 0);
  CHECK(headroom.nonfinite == 0 && headroom.peak <= 1.0f,
        "weather contribution respects the mixer's remaining headroom");
  free(buffer);
  return 0;
}

static int test_recorded_storm_phases(void) {
  const int frames=RATE*52;
  float *out=calloc((size_t)frames*2,sizeof(float));
  CHECK(out!=NULL,"allocate recorded storm phase sweep");
  for(int phase=0;phase<4;phase++) {
    weather_audio_reset();WeatherState quiet=clear_state();
    if(phase)render(out,RATE*phase*8,&quiet,1,0,1,1,1,0);
    memset(out,0,(size_t)frames*2*sizeof(float));
    int arrivals[3]={0},count=0;uint32_t last=0;
    for(int offset=0;offset<frames;offset+=CHUNK) {
      int n=frames-offset;if(n>CHUNK)n=CHUNK;
      // Publish at the game's slower cadence, independently of audio blocks.
      int publication=(offset/(RATE/10))*(RATE/10);
      WeatherState state=weather_state_sample(1,3,1,publication/(double)RATE,14,0x53474f4cU);
      if(state.event_id&&state.event_id!=last&&state.thunder_age>=0) {
        if(count<3)arrivals[count++]=offset;last=state.event_id;
      }
      weather_audio_publish(&state,1,1);weather_audio_mix(out+(size_t)offset*2,n,1,1);
    }
    CHECK(count==3,"recorded phase sweep covers three naturally delayed events");
    for(int event=0;event<count;event++) {
      int at=arrivals[event];
      Metrics before=measure(out+(size_t)(at-RATE)*2,RATE*4/5,0);
      Metrics after=measure(out+(size_t)at*2,RATE*9/5,0);
      double ratio=after.low_rms/(before.low_rms+1e-12);
      printf("METRICS phase %d event %d low-band rise %.3f\n",phase*8,event,ratio);
      CHECK(ratio>1.5,"each rumble rises over recorded bass across loop phases and game cadence");
      CHECK(after.nonfinite==0&&after.peak<=.30f,"phase sweep mix remains finite and bounded");
    }
  }
  free(out);return 0;
}

static int test_recorded_variants(void) {
  if(!weather_audio_recorded_thunder_count())return 0;
  CHECK(weather_audio_recorded_thunder_count()==4,"four distinct recorded thunder clips load");
  weather_audio_reset();WeatherState state=clear_state();float chunk[CHUNK*2]={0};
  render(chunk,CHUNK,&state,1,1,1,1,1,0);
  int previous=-1,seen=0,bag=0;
  for(unsigned i=1;i<=24;i++) {
    state.event_id=i*7919u;state.thunder_age=-.1;
    memset(chunk,0,sizeof chunk);render(chunk,CHUNK,&state,1,1,1,1,1,0);
    state.thunder_age=0;
    memset(chunk,0,sizeof chunk);render(chunk,CHUNK,&state,1,1,1,1,1,0);
    uint32_t played=0;int variant=weather_audio_last_thunder_variant(&played);
    CHECK(played==state.event_id&&variant>=0&&variant<4,"receipt identifies recorded event and actual clip");
    CHECK(variant!=previous,"consecutive thunder events do not repeat a recording");
    previous=variant;seen|=1<<variant;
    bag|=1<<variant;
    if(i%4==0){CHECK(bag==15,"all four recordings play before the shuffle bag repeats");bag=0;}
  }
  CHECK(seen==15,"varied event sequence exercises all four recordings");
  return 0;
}

static int test_distant_storm(const char *directory){
  const int frames=RATE*4;float *buffer=calloc((size_t)frames*2,sizeof(float));CHECK(buffer,"distant buffer");
  Metrics metrics[2];
  for(int distant=0;distant<2;distant++){
    weather_audio_reset();memset(buffer,0,(size_t)frames*2*sizeof(float));WeatherState w=clear_state();
    render(buffer,RATE,&w,1,1,1,1,1,0);w.event_id=12345;w.thunder_age=-.1;
    if(distant){w.distant_thunder=.24;w.distant_event_id=12345;w.distant_age=-.1;}
    memset(buffer,0,(size_t)frames*2*sizeof(float));render(buffer,CHUNK,&w,1,1,1,1,1,0);
    CHECK(measure(buffer,CHUNK,0).peak==0,"no premature near/distant cue");
    w.thunder_age=0;w.distant_age=0;memset(buffer,0,(size_t)frames*2*sizeof(float));
    render(buffer,frames,&w,1,1,1,1,1,1);metrics[distant]=measure(buffer,frames,0);
    CHECK(metrics[distant].nonfinite==0&&metrics[distant].peak<=.30f,"distant bounded");
    char path[1024];CHECK(path_join(path,sizeof path,directory,distant?"distant-storm.wav":"near-storm.wav")&&write_wav(path,buffer,frames),"save comparison mix");
  }
  CHECK(metrics[1].rms>0.000001&&metrics[1].rms<metrics[0].rms*.5,"distant recording audible and quieter");
  CHECK(metrics[1].high_rms/metrics[1].rms<metrics[0].high_rms/metrics[0].rms,"distance removes sharp high frequencies");
  printf("METRICS distant/near RMS %.4f; high-band ratios %.4f/%.4f\n",metrics[1].rms/metrics[0].rms,metrics[1].high_rms/metrics[1].rms,metrics[0].high_rms/metrics[0].rms);
  free(buffer);return 0;
}

static int test_night_shelter(const char *directory){
  const int frames=RATE*4;float *day=calloc((size_t)frames*2,sizeof(float)),*night=calloc((size_t)frames*2,sizeof(float)),*delta=calloc((size_t)frames*2,sizeof(float));
  CHECK(day&&night&&delta,"night shelter buffers");double energy[4];
  for(int stage=0;stage<4;stage++){
    WeatherState a=clear_state();a.rain=stage==1?.25:stage>=2?1:0;a.wind=stage>=2?.9:0;a.storm=stage>=2?1:0;a.wildlife_legacy=stage==3;
    WeatherState b=a;b.night=1;
    memset(day,0,(size_t)frames*2*sizeof(float));memset(night,0,(size_t)frames*2*sizeof(float));
    weather_audio_reset();render(day,frames,&a,.5,1,1,1,1,0);
    weather_audio_reset();render(night,frames,&b,.5,1,1,1,1,0);
    for(int i=0;i<frames*2;i++)delta[i]=night[i]-day[i];
    Metrics m=measure(delta,frames,RATE);CHECK(m.nonfinite==0,"sheltered insect difference finite");energy[stage]=m.rms;
    char path[1024],name[80];snprintf(name,sizeof name,"night-insects-%d.wav",stage);
    CHECK(path_join(path,sizeof path,directory,name)&&write_wav(path,delta,frames),"save isolated muted insect difference");
  }
  CHECK(energy[0]>.00015,"calm night insects remain audible");CHECK(energy[1]>0&&energy[1]<energy[0]*.8,"drizzle reduces insect bed");
  CHECK(energy[2]==0,"storm adds no insect sound over identical day storm mix");CHECK(energy[3]>.00015,"legacy restores insect layer without changing rain/thunder source");
  printf("METRICS night insect-only RMS calm %.7f drizzle %.7f storm %.7f legacy %.7f\n",energy[0],energy[1],energy[2],energy[3]);
  free(day);free(night);free(delta);return 0;
}

static int test_recorded_layers(const char *directory,const char *pack) {
  CHECK(weather_audio_load_rain("build/nonexistent-weather-pack")==0,"missing pack retains fallback");
  CHECK(weather_audio_load_rain(pack)==3,"all three PCM rain layers load");
  if(test_recorded_variants())return 1;
  if(test_distant_storm(directory))return 1;
  const int frames=RATE*4;
  float *buffer=calloc((size_t)frames*2,sizeof(float));
  CHECK(buffer!=NULL,"recorded rain buffer");
  double rms[3];
  for(int i=0;i<3;i++) {
    const double levels[3]={.25,.6,1};
    weather_audio_reset();memset(buffer,0,(size_t)frames*2*sizeof(float));
    WeatherState state=clear_state();state.rain=levels[i];
    render(buffer,frames,&state,1,1,1,1,1,0);
    Metrics m=measure(buffer,frames,RATE);
    CHECK(m.nonfinite==0&&m.peak<=.30f,"recorded rain bounded and finite");
    rms[i]=m.rms;
    char path[1024],name[64];snprintf(name,sizeof name,"recorded-rain-%d.wav",i);
    CHECK(path_join(path,sizeof path,directory,name)&&write_wav(path,buffer,frames),"recorded analysis clip");
  }
  CHECK(rms[0]>.003&&rms[1]>rms[0]*1.3&&rms[2]>rms[1]*1.2,"light/steady/heavy are audibly distinct levels");
  printf("METRICS recorded rain RMS %.5f %.5f %.5f\n",rms[0],rms[1],rms[2]);
  const int storm_frames=RATE*8;
  float *storm=calloc((size_t)storm_frames*2,sizeof(float));
  float *bed=calloc((size_t)storm_frames*2,sizeof(float));
  CHECK(storm&&bed,"recorded storm comparison buffers");
  for(int pass=0;pass<2;pass++) {
    weather_audio_reset();WeatherState state=clear_state();state.rain=state.storm=1;
    float *out=pass?storm:bed;
    render(out,RATE*3,&state,1,1,1,1,1,0);
    if(pass){state.event_id=123;state.strike_age=0;state.thunder_age=-.4;}
    render(out+RATE*6,RATE*5,&state,1,1,1,1,1,1);
  }
  CHECK(memcmp(storm,bed,RATE*6*sizeof(float))==0,"no early thunder or bed dip before a new event");
  Metrics audible=measure(storm+RATE*7,RATE*2,0),baseline=measure(bed+RATE*7,RATE*2,0);
  printf("DIAGNOSTIC recorded storm low %.6f baseline %.6f, total %.6f baseline %.6f\n",audible.low_rms,baseline.low_rms,audible.rms,baseline.rms);
  // The intentional rain dip lowers total energy. Verify the added bass
  // proportion rather than incorrectly requiring the whole bed to get louder.
  // Actual native AV separately requires a >1.5x local thunder energy rise.
  CHECK(audible.low_rms/audible.rms>baseline.low_rms/baseline.rms*1.05,
        "delayed thunder adds low-frequency contrast under recorded rain");
  CHECK(audible.nonfinite==0&&audible.peak<=.30f,"focused thunder mix remains finite and bounded");
  char storm_path[1024];
  CHECK(path_join(storm_path,sizeof storm_path,directory,"recorded-storm-balanced.wav")&&write_wav(storm_path,storm,storm_frames),"balanced storm analysis clip");
  printf("METRICS recorded storm low-band ratio %.3f\n",audible.low_rms/baseline.low_rms);
  free(storm);free(bed);
  if(test_recorded_storm_phases())return 1;
  weather_audio_shutdown();free(buffer);return 0;
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: test_weather_audio <evidence-directory>\n");
    return 3;
  }
  if (test_silence_and_gains()) return 1;
  if (test_weather_beds(argv[1])) return 1;
  if (test_night_shelter(argv[1])) return 1;
  if (test_thunder(argv[1])) return 1;
  if (test_delayed_publication_attack()) return 1;
  if (test_clipping_and_crossfade()) return 1;
  if (test_recorded_layers(argv[1],argc>2?argv[2]:"art_local/weather")) return 1;
  printf("PASS weather audio: %d assertions; analysis WAVs in %s\n", checks, argv[1]);
  return 0;
}
