# WeatherPoint: product facts

Derived 2026-12-14 from the app repo's docs (`AGENTS.md`, `APP_PRIVACY.md`, `SUBSCRIPTION_PLAN.md`, `BACKLOG.md`,
`ALERT_RULES.md`, `TRAVEL_ALERTS.md`) and the discomfort-alert rules in code. **Refresh at every release.**
Agents may state anything in "Confirmed" and must not promise anything in "Not shipped / unconfirmed".

## Identity

- Name: **WeatherPoint** (paid tier: **WeatherPoint Pro**). iPhone app with an Apple Watch app, Home Screen widgets,
  Live Activities and Dynamic Island. Minimum iOS 16.0.
- Publisher: **TRIEAS APPS & MEDIA LLC**. Website: trieasapps.com (privacy: trieasapps.com/privacy, terms: trieasapps.com/terms).
- Launch: App Store, expected about 2026-12-21 (not yet live when this was written; replace with the real link).
- Opens to the person's current location on a first install. Light and dark mode. Metric or imperial.

## Confirmed: what it does

**Forecast**
- Current conditions card with a plain-language summary, a "Next 24 Hours" hourly card, and a 10 Days tab.
- Weather data comes from **Apple WeatherKit**; the app shows Apple's required credit line.
- Rain and snow are shown by one consistent rule everywhere: three falling drops when rain is expected, one drop when it is
  only a chance, nothing when the chance is under 5% under a plain sky. A day with both rain and snow shows both amounts.
- 3D weather icons (a custom set), with night variants.
- Saved locations (search with Apple Maps suggestions), each shown with its country code.
- Radar view.

**Charts tab**
- Temperature, precipitation (rain and snow), wind and gusts, humidity, UV, visibility, cloud cover and pressure.
  Tap a chart to scroll **10 days** of it (smooth scrolling on iOS 17 and later; swipe-by-day on iOS 16).
  Long-press and drag to reorder the charts.

**Alerts tab** (everything here is set up by the person; nothing sends until they choose)
- **Rain & Snow Alerts**, with a **Live Activity / Dynamic Island** that shows rain or snow coming within about an hour and
  while it falls.
- **Daily Weather Digest**: one morning notification (9 AM until changed), for a chosen place or whichever is shown.
- **Discomfort Alerts**: 15 alerts for how weather actually feels, each with plain-language "what you may notice" and
  "what to do" text, up to three severity tiers, and a delivery window the person sets (8 AM to 9 PM until changed).
  The names: Feels-Like Heat / Dangerous Heat, Sticky Air (dew point), Swampy Air / Heat Envelope, Steamy After Rain,
  Raw Chill (damp cold), Biting Wind / Frostbite Risk (wind chill), Black Ice Risk, No Relief Tonight (overnight heat),
  Scorching Sun, Fast Sunburn (very high UV), Sneezy Day (high pollen), Bad Air Day / Trapped Pollution (air quality),
  plus two "amplifier" notes, Direct Sun and Stagnant Air, that add context to other alerts when switched on.
  At most 3 alerts are sent in a day's window and each alert waits at least 12 hours before repeating.
- **High Wind Alert**: the person sets the gust speed that matters (28 mph until changed) and when to be told.
- **Severe Weather Alerts**: official government alerts through WeatherKit, **US, Canada, Mexico and Europe only**.
  Free for everyone, always.
- **My Alerts**: build custom alerts from conditions (rain chance, temperature, UV, wind gusts, days without rain,
  24-hour rain or snow totals) and combine up to 6 that must all be true in the same hour; templates to start from; a rule
  per place, any saved or searched place.
- **Travel Alerts**: add a trip (place and dates) and get one summary notification a chosen number of days before
  (a day before at 9 AM until changed). Trips can be suggested from the person's calendar (read on the phone only, and the
  person confirms each) or added by voice with Siri.

**Route tab**: weather along a driving route (two addresses), not just at the start and the end.

**Widgets and Watch**
- Home Screen widgets (a current-weather widget and a forecast widget, small to large), configurable to Current Location or a
  chosen place. A widget keeps showing its last good forecast if a refresh fails.
- Apple Watch app (Now, Hourly, 10 Days and Graphs pages, plus a place picker) and watch complications: 15 readings to choose
  from (temperature, feels-like, high/low, humidity, UV, wind, rain chance and amount, visibility, pressure, sunrise/sunset,
  hourly trends), plus rain and snow chart complications. The units choice follows to the watch.

**Air quality and pollen**
- Air quality uses the US EPA index (from OpenWeather's measurements). Pollen from Google. Both are readings for now, not
  forecasts; credits are shown in the app ("Weather data provided by OpenWeather", "Includes data from Google Maps").

**Privacy (the honest version)**
- No ads, no third-party SDKs, no tracking, no account or sign-in, no data sold.
- The app **does** send the coordinates of a place being looked at to WeatherPoint's server, which passes them to Apple,
  Google and OpenWeather to get the forecast. Not stored per request and not linked to a person. So never say location
  "never leaves your phone".
- Calendar events are read on the phone only and never sent anywhere.
- One anonymous daily usage report (counts and settings, no location, no identifier). Turn it off in Settings > About.
  It does not send anything until the person has answered a one-time prompt.

## Pricing (decided, confirm in App Store Connect before quoting)

- Free trial of **1 month**, then **$0.99 a month** or about **$9 a year** (exactly $8.99 or $9.00, depending on Apple's price
  points). Prices show in the buyer's currency. Always say "confirm price in the App Store listing" in a draft until the
  listing is live.
- Free tier (planned): Home, 10 Days, Radar, 1 saved place besides Current Location, first 24 hours of each chart, the AQI
  number, and Severe Weather Alerts. Pro (planned): everything that comes to the person (all custom alerts, Discomfort,
  Digest, High Wind, Travel, Live Activity, widgets, Watch, Route, unlimited places, 10-day charts, pollen).
  **This split is a plan, the gating code was written but not yet compiled or run, and it can change before launch.**

## Not shipped / unconfirmed (do not promise)

- **Alerts are planned on the phone from the latest forecast**, mostly checked whenever the app is opened or comes to the
  foreground; there is no server push yet for these. Never claim "instant", "real-time" or "even if you never open the app".
  Say "set it once, and it tells you before it happens" only with the caveat that it works from the last forecast the app saw.
- Widgets refreshing by server push (built, off, unverified on a device). Weather-credit line on widgets and the watch.
- Minute-by-minute rain. Pollen or air-quality *forecasts*. A weather map with layers beyond radar.
- Languages other than English (localization is planned, not confirmed shipped).
- Server-side check of Pro status. Android, iPad-specific design, Mac app: none exist.
- Anything about accuracy being "better than" another named app. No comparisons by name.
- Any safety guarantee ("prevents accidents", "keeps you safe"). Alerts are information, the app's terms say do not rely on
  it alone for safety decisions.

## Differentiators worth leading with (all confirmed)

1. Alerts for how weather **feels** and what it does to a day (sticky air, raw chill, black ice, fast sunburn, sneezy days), not
   just temperature and rain.
2. Alerts you can build from your own numbers (the gust speed that matters to you; "above 80, UV high, no wind").
3. Weather **along a route** and trip summaries before you travel.
4. Ten days of charts you can scroll, plus widgets and a real Apple Watch app.
5. Calm and private: no ads, no trackers, no account.
