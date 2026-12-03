---
title: Todo
section: Apps
order: 15
topics: todo, todos, to-do list
---
Todo keeps two lists: the todos you write yourself, and the system todos the game keeps for you. Open it from **NetOS → Apps → Todo**, the desktop icon, or the todo count in the system tray.

## My todos

Type a todo in the box at the top and press **Add** (or Enter). Tick its box when it is done; a done todo stays in the list, struck through, until you delete it. **Edit** (or a double click on the text) rewords a todo; Enter saves, Escape cancels. **Delete** removes it.

Drag a todo by its handle to put it somewhere else in the list. With the keyboard, select a todo and press Alt+Up or Alt+Down to move it one place.

Your todos are saved with the game: a save slot keeps them, and loading another slot brings that game's todos.

## Add to todo

Mail messages, tickets and Monitor alerts have an **Add to todo** button. It adds a todo with the subject and an **Open mail**, **Open ticket** or **Open alert** link that takes you back to it. While that todo is open, pressing the button again does not add a second one.

## System todos

The game lists what needs doing now. These todos cannot be deleted: each disappears by itself once the work is done.

|System todo|Shown while|Goes away when|
|---|---|---|
|Story|a story step is in progress (the newest story mail)|the step is done|
|Ticket|a fault or security ticket has two working days or less left on its SLA|the ticket is resolved, or its SLA has breached|
|Deliver|a signed customer is not yet live|the customer goes live; see [Provisioning a customer](provisioning.md)|
|Critical alert|a critical Monitor alert is firing|you acknowledge it in [Monitor](app-monitor.md), or it resolves|
|Reply|a side story waits for you|you fix the problem or decline it|

Each system todo links to its mail, ticket or alert, and shows its due day when it has one.

## The tray

The tray's todo count is your open todos plus every system todo. Click it to open Todo.
