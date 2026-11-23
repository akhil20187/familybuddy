"""The plan: a short list of steps the model writes before it uses the browser.

Why: tried with Gemma on real sites, the model sometimes gave up early, sometimes answered
without reading the pages it had opened, and sometimes stopped at the first page that looked
like enough. Telling it "be thorough" is only wording. So the plan is kept here, in code,
and the loop in agent.py will not send the reply while a step is still open.

A step is closed in one of two ways:
  done       the model did it, and says what it found. Each step marked done needs a
             browser step of its own that really worked, seen before it was marked.
  could_not  the model could not do it, and says why. That is an honest ending too.

One plan lasts for one message from the family. It is never saved.
"""

MOST_STEPS = 8

TOOL = {
    "name": "plan",
    "description": (
        "Your plan for a job that needs the browser. You must make a plan before your first "
        "browser step, and your reply is not sent until every step is closed.\n"
        "- make: write the plan. Give 'goal' (what the person wants), 'steps' (2 to 8 short "
        "steps, each one a page to visit or a thing to read, in order) and 'answer_needs' "
        "(what your reply must contain to be a full answer). If the person asks about several "
        "things, give each its own step. If a list page only gives part of the answer, add a "
        "step to open the item's own page.\n"
        "- done: close a step you have finished. Give 'step' (its number) and 'found' (what "
        "you learned from the page, in a few words). Mark a step done only after you have seen "
        "the browser's answer for it, never in the same turn as the browser step itself.\n"
        "- could_not: close a step you could not do. Give 'step' and 'reason'. Try another way "
        "first, such as a different page or link. Then tell the person plainly what you could not do.\n"
        "A new plan replaces the old one, but only before your first try at a reply."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": ["make", "done", "could_not"]},
            "goal": {"type": "string", "description": "For make: what the person wants."},
            "steps": {"type": "array", "items": {"type": "string"}, "description": "For make: the steps, in order."},
            "answer_needs": {"type": "string", "description": "For make: what the reply must contain."},
            "step": {"type": "integer", "description": "For done and could_not: the step's number, starting at 1."},
            "found": {"type": "string", "description": "For done: what you learned."},
            "reason": {"type": "string", "description": "For could_not: why not."},
        },
        "required": ["action"],
    },
}


class Plan:
    """The plan for one message. The loop makes a fresh one each time."""

    def __init__(self):
        self.goal = ""
        self.answer_needs = ""
        self.steps = []          # each: {"text": ..., "state": "open" | "done" | "could_not", "note": ...}
        self.work_at_make = 0     # browser steps that had worked when the plan was made
        self.held_back = False    # set by the loop once a reply was held back

    @property
    def made(self):
        return bool(self.steps)

    def open_steps(self):
        """The steps not yet closed, as 'step 2: read the product page'."""
        return ["step " + str(number) + ": " + step["text"]
                for number, step in enumerate(self.steps, start=1) if step["state"] == "open"]

    def as_text(self):
        marks = {"open": "[ ]", "done": "[x]", "could_not": "[could not]"}
        lines = ["Goal: " + self.goal, "The reply must contain: " + self.answer_needs]
        for number, step in enumerate(self.steps, start=1):
            note = " -> " + step["note"] if step["note"] else ""
            lines.append(marks[step["state"]] + " step " + str(number) + ": " + step["text"] + note)
        return "\n".join(lines)

    def use(self, tool_input, work):
        """Carry out one plan request and say what happened.

        `work` is how many browser steps had worked before the model wrote this request.
        """
        action = tool_input.get("action")
        if action == "make":
            return self.make(tool_input, work)
        if action not in ("done", "could_not"):
            raise ValueError("The action must be make, done or could_not.")
        if not self.made:
            raise ValueError("There is no plan yet. Use action 'make' first.")
        number = tool_input.get("step")
        if not isinstance(number, int) or not 1 <= number <= len(self.steps):
            raise ValueError("Give 'step' as a number from 1 to " + str(len(self.steps)) + ".")
        step = self.steps[number - 1]

        if action == "could_not":
            reason = str(tool_input.get("reason") or "").strip()
            if not reason:
                raise ValueError("Give a 'reason': why could you not do this step?")
            step["state"], step["note"] = "could_not", reason
        else:
            found = str(tool_input.get("found") or "").strip()
            if not found:
                raise ValueError("Give 'found': what did you learn from the page?")
            already_done = sum(1 for other in self.steps if other["state"] == "done" and other is not step)
            if work - self.work_at_make <= already_done:
                # Tried with Gemma: asking for a browser step since the *last* mark made it
                # open a page again just to earn the mark. So the count is over the whole plan.
                raise ValueError(
                    "Not marked done: there are not enough browser steps behind it yet, "
                    "or you marked this in the same turn as the browser step, before seeing its answer. "
                    "Do the step with the browser, look at what comes back, then mark it done. "
                    "If you cannot do it, use could_not with the reason.")
            step["state"], step["note"] = "done", found

        still_open = self.open_steps()
        if still_open:
            return self.as_text() + "\n\nNext: " + still_open[0]
        return (self.as_text() + "\n\nEvery step is closed. Before you reply, check that your reply contains: "
                + self.answer_needs + ". Say plainly anything you could not do or did not check.")

    def make(self, tool_input, work):
        if self.held_back:
            raise ValueError(
                "The plan cannot be replaced now. Close its open steps one by one: do a step with "
                "the browser and mark it done, or mark it could_not with the reason. "
                "Do not start again from the first step.")
        goal = str(tool_input.get("goal") or "").strip()
        needs = str(tool_input.get("answer_needs") or "").strip()
        steps = tool_input.get("steps")
        if not isinstance(steps, list):
            steps = []
        steps = [str(step).strip() for step in steps if str(step).strip()]
        if not goal or not needs:
            raise ValueError("A plan needs a 'goal' and 'answer_needs' (what the reply must contain).")
        if not 1 <= len(steps) <= MOST_STEPS:
            raise ValueError("A plan needs between 1 and " + str(MOST_STEPS) + " steps.")
        self.goal, self.answer_needs = goal, needs
        self.steps = [{"text": step, "state": "open", "note": ""} for step in steps]
        self.work_at_make = work
        return "Plan saved.\n" + self.as_text() + "\n\nNow start on step 1."
