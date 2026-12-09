#include "port/golf/weather_game.h"
#include <assert.h>
#include <stdio.h>

static WeatherState weather(int enabled, double rain, double storm) {
  WeatherState state = {0};
  state.enabled = enabled;
  state.rain = rain;
  state.storm = storm;
  return state;
}

int main(void) {
  int checks = 0;
  WeatherGameConfig config = {1, 1, 1, 1, 1};
  WeatherState clear = weather(1, 0, 0);
  WeatherState rain = weather(1, 0.65, 0);
  WeatherState storm = weather(1, 0.65, 0.65);

  weather_game_publish(&rain, &config);
  assert(weather_game_roll_friction(8, 0, 2) == 4); checks++;
  assert(weather_game_roll_friction(4, 151, 1) == 3); checks++;
  assert(weather_game_roll_friction(0, 17, 18) == 0); checks++;
  assert(weather_game_roll_friction(8, 0, 13) == 8); checks++;
  assert(weather_game_roll_friction(8, 0, 17) == 8); checks++;
  assert(weather_game_roll_friction(8, 0, 20) == 8); checks++;
  assert(weather_game_roll_friction(8, -1, 2) == 8); checks++;
  assert(weather_game_roll_friction(8, 152, 2) == 8); checks++;
  assert(weather_game_roll_friction(-1, 0, 2) == -1); checks++;
  assert(weather_game_roll_friction(100, 0, 2) == 100); checks++;
  assert(weather_game_arrival_mood(4, 0) == 3); checks++;
  assert(weather_game_arrival_mood(-10, 0) == -10); checks++;
  assert(weather_game_arrival_mood(4, 152) == 4); checks++;

  weather_game_publish(&storm, &config);
  assert(weather_game_roll_friction(8, 0, 2) == 3); checks++;
  assert(weather_game_roll_friction(4, 0, 2) == 2); checks++;
  assert(weather_game_arrival_mood(4, 0) == 2); checks++;

  weather_game_publish(&clear, &config);
  assert(weather_game_roll_friction(8, 0, 2) == 8); checks++;
  assert(weather_game_arrival_mood(4, 0) == 4); checks++;
  WeatherState cloudy = weather(1, 0, 0);
  weather_game_publish(&cloudy, &config);
  assert(weather_game_roll_friction(4, 1, 1) == 4); checks++;
  assert(weather_game_arrival_mood(4, 1) == 4); checks++;

  WeatherState disabled = weather(0, 1, 1);
  weather_game_publish(&disabled, &config);
  assert(weather_game_roll_friction(8, 0, 2) == 8); checks++;
  assert(weather_game_arrival_mood(4, 0) == 4); checks++;
  WeatherGameConfig look_only = {0, 1, 1, 1, 1};
  weather_game_publish(&storm, &look_only);
  assert(weather_game_roll_friction(8, 0, 2) == 8); checks++;
  assert(weather_game_arrival_mood(4, 0) == 4); checks++;

  WeatherGameConfig invalid_config = {1, 99, -3, 99, -2};
  weather_game_publish(&rain, &invalid_config);
  assert(weather_game_roll_friction(8, 0, 2) == 3); checks++;
  assert(weather_game_arrival_mood(4, 0) == 2); checks++;
  WeatherState invalid_weather = weather(1, 2.0, -1.0);
  weather_game_publish(&invalid_weather, &config);
  assert(weather_game_roll_friction(8, 0, 2) == 3); checks++;
  assert(weather_game_arrival_mood(4, 0) == 2); checks++;
  WeatherState nan_weather = weather(1, 0.0 / 0.0, 0.0 / 0.0);
  weather_game_publish(&nan_weather, &config);
  assert(weather_game_roll_friction(8, 0, 2) == 8); checks++;
  assert(weather_game_arrival_mood(4, 0) == 4); checks++;

  weather_game_publish(NULL, &config);
  assert(weather_game_roll_friction(8, 0, 2) == 8); checks++;
  assert(weather_game_arrival_mood(4, 0) == 4); checks++;
  printf("PASS weather game: %d checks\n", checks);
  return 0;
}
