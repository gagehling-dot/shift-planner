"""Fills a test emulator's calendar with example data like the mockup's (never a real phone)."""
import json, subprocess, sys, datetime as dt
from pathlib import Path
ADB = str(Path.home() / 'Library/Android/sdk/platform-tools/adb')
serial = next((l.split()[0] for l in subprocess.run([ADB, 'devices'], capture_output=True, text=True).stdout.splitlines() if l.startswith('emulator-')), None)
if not serial: sys.exit('No emulator running')
def sh(cmd): return subprocess.run([ADB, '-s', serial, 'shell', cmd], capture_output=True, text=True).stdout
Q = '?caller_is_syncadapter=true\\&account_name=test\\&account_type=LOCAL'
def q(v): return "'" + str(v).replace("'", "'\\''") + "'"
def insert(table, vals):
    args = ' '.join('--bind ' + q(f"{k}:{'i' if isinstance(v, int) and v < 2**31 else 'l' if isinstance(v, int) else 's'}:{str(v).replace(':', chr(92) + ':')}") for k, v in vals.items())
    out = sh(f'content insert --uri content://com.android.calendar/{table}{Q} {args}')
    if out.strip(): print(table, out.strip()[:300])
def calendar(name):
    insert('calendars', dict(account_name='test', account_type='LOCAL', name=name, calendar_displayName=name, calendar_color=-8750470, calendar_access_level=700, ownerAccount='test', sync_events=1, visible=1, calendar_timezone='Europe/Berlin'))
    for line in sh('content query --uri content://com.android.calendar/calendars --projection _id:calendar_displayName').splitlines():
        if line.endswith('calendar_displayName=' + name): return int(line.split('_id=')[1].split(',')[0])
    sys.exit('calendar not created')
from zoneinfo import ZoneInfo
TZ = ZoneInfo('Europe/Berlin'); UTC = dt.timezone.utc
today = dt.date.today()
def ms(day, hm, tz=TZ): return int(dt.datetime.combine(today + dt.timedelta(day), dt.time.fromisoformat(hm), tz).timestamp() * 1000)
def event(cal, title, day, a, b, place='', over=0, color=None, free=0):
    e = dict(calendar_id=cal, title=title, dtstart=ms(day, a), dtend=ms(day + over, b), eventTimezone='Europe/Berlin', eventLocation=place, availability=free)
    if color: e['eventColor'] = int(color, 16) - 2**32
    insert('events', e)
def allday(cal, title, day, notes=''):
    insert('events', dict(calendar_id=cal, title=title, dtstart=ms(day, '00:00', UTC), dtend=ms(day + 1, '00:00', UTC), eventTimezone='UTC', allDay=1, availability=1, description=notes))
sh(f'content delete --uri content://com.android.calendar/calendars{Q}')
main = calendar('Shift Planner'); lst = calendar('Shift Planner – normal days')
G, P, B = 'ff16a34a', 'ffdb2777', 'ff475f8a'
event(main, 'Gym', 0, '18:00', '19:30', color=G)
event(main, 'Patient examination', 3, '11:00', '12:30', color=B)
event(main, 'Dance class', 3, '20:30', '22:00', color=G)
event(main, 'Call patient', 6, '09:00', '09:45', color=B)
event(main, 'Spätdienst', 1, '12:00', '20:00', 'Lichtenrade')
event(main, 'Nachtdienst', 1, '20:00', '08:00', 'Lichtenrade', 1)
event(main, 'Family dinner', 2, '18:00', '22:00', color=P)
event(main, 'Party', 4, '22:00', '01:00', color=P, over=1)  # runs past midnight
event(main, 'Late trip', 6, '22:00', '08:00', color=G, over=1) # and into the hours shown
event(main, 'Brunch', 4, '11:00', '13:00', color=P)
event(main, 'Tagedienst', 5, '08:00', '20:00', 'Lichtenrade')
event(main, 'Call', 6, '10:00', '10:15', color=B)        # very short, on top of a normal day
event(main, 'Lunch', 6, '12:00', '13:30', color=P)       # overlaps the normal day
event(main, 'Early run', 7, '04:30', '05:30', color=G)   # before the hours shown
event(main, '☑ Reminder', 7, '17:00', '17:15', color=B, free=1)
allday(main, '🌴 Urlaub', 8); allday(main, '🏠 Home office', 6)
day = lambda n: (today + dt.timedelta(n)).isoformat()
allday(lst, 'Normal days (for the widget)', -51, json.dumps({'v': 1, 'from': day(-28), 'to': day(183), 'name': 'Normal day', 'start': '09:00', 'end': '15:00', 'place': 'Reinickendorf', 'color': '#7385a3',
    'days': [day(n) for n in (-1, 0, 6, 7)], 'shifts': ['Normal day', 'Frühdienst', 'Spätdienst', 'Nachtdienst', 'Tagedienst'],
    'places': {'Buch': '#4f6a8f', 'Lichtenrade': '#34425e', 'Reinickendorf': '#7385a3'}, 'cats': {'4': '#db2777'}, 'free': ['07:00', '23:00', 30], 'holidays': [day(3), day(4)]}, separators=(',', ':'), ensure_ascii=False))
print(sh('content query --uri content://com.android.calendar/events --projection title:eventColor').count('Row'), 'events')
