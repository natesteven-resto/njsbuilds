# 90 Days — plan

Working name. Idea from Mandy (2026-12-19): instead of a paper 90-day goal
journal, keep it all in an app.

The inspiration was an ad for a paper "Successful Man Journal". This app is
our own design: don't copy that brand, its name, its layout or its wording.
It should also work for anyone, not just men.

## The idea in one line

Pick your goals and a few daily rules, then check them off every day for
90 days. A short daily journal entry and a visible streak keep you honest.

## Who it's for

People who want a structured 90-day reset (fitness, habits, discipline) and
won't keep up a paper journal.

## Core features (version 1)

1. **Start a 90-day run**
   - Name it, set a start date, and write 1–3 goals for the 90 days.
   - Pick daily rules from a starter list or write your own. There are two
     kinds:
     - **Check rules:** done or not done (no alcohol, cold shower,
       no junk food).
     - **Count rules:** a number with a daily target (water in liters,
       steps, push-ups, hours of sleep, pages read).
   - Starter routine (all optional and editable): 3 L water, 7 hours of
     sleep, 10,000 steps, 100 push-ups, cold shower, no alcohol, protein
     with breakfast, and the daily journal entry.
2. **Today screen**
   - "Day 23 of 90" at the top.
   - The rules as big tap targets. Check rules toggle. Count rules have
     +/– buttons and quick-add amounts (+250 ml, +25 push-ups).
   - A journal box with three short prompts:
     - a goal I'm working toward
     - one thing I'm grateful for
     - what I got done today
   - The day counts as complete when every rule is done.
3. **Progress**
   - A 90-square grid colored for each day: complete, partial or missed.
   - The current streak and the best streak.
   - Tap a day to see what you did and read that day's journal entry.
4. **Apple Health**
   - Read steps and sleep, so those rules check themselves off.
   - Ask permission only when the user turns it on.
5. **Reminders**
   - A morning one ("Day 23 — here's today") and an evening one
     ("2 rules left"). The user picks the times.
6. **End of the run**
   - A day-90 summary: completion %, best streak, the goals, and a few
     journal highlights.
   - Then start the next 90 days, keeping or changing the rules.

## Later (not in version 1)

- An accountability partner who can see your grid and send a nudge.
- A weekly look-back with a short AI summary of your journal entries.
- Workout plans that plug into the push-up and exercise rules (see the
  njsbuilds /WO workouts).
- Photo progress (one photo a week).
- Widgets: today's checklist on the Home or Lock Screen.

## How to build it

- **Phone app:** Expo + expo-router (the same setup as
  `~/code/rackrenter/mobile`) for iPhone first.
- **Data:** stored on the phone first, so it works offline with no account.
  Cloud sync (Supabase) only once there's a reason, like partners or a
  new phone.
- **Look:** clean, big type, one main action per screen, dark mode.
- **No App Store or TestFlight upload** until the user asks.
- **Commit** with
  `git -c user.email=266866114+natesteven-resto@users.noreply.github.com`.

## First steps

1. Create the Expo app in this folder and get it running in the iOS
   Simulator.
2. The data model: run, goal, rule (check or count, plus a target), day
   log, journal entry.
3. Setup flow, then the Today screen, then the Progress grid.
4. Reminders, then Apple Health.
5. Show the user screenshots from the simulator and ask what to change.
