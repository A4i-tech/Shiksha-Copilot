import os

from playwright.sync_api import expect

BASE_URL = os.getenv("FRONTEND_URL")

# The phone width named in the acceptance criteria of #786.
MOBILE_VIEWPORT = {"width": 360, "height": 800}

# Names set in the templates as fixed English attributes (not translated), so they are stable in every language.
OPEN_MENU = "Open navigation menu"
CLOSE_MENU = "Close navigation menu"


def test_lp_incomplete_submit_shows_first_problem_on_mobile(logged_in_page, step):
    """
    Regression #786: an incomplete Lesson Plan submit at 360px must bring the first
    problem into view and focus, with its error message linked for screen readers.
    The teacher's single board/medium/class may be filled in automatically, so the
    test does not assume which field comes first, and it reads no message text, so
    it passes in any app language.
    """
    page = logged_in_page
    page.set_viewport_size(MOBILE_VIEWPORT)

    with step("Open the Lesson Plan form"):
        page.goto(f"{BASE_URL}/#/content-generation/lesson-plan")
        page.wait_for_load_state("networkidle")

    submit = page.locator("form button[type='submit']")
    with step("Submit the form with the chapter and sub-topic still empty"):
        expect(submit).to_be_enabled()
        submit.click()

    focused = page.locator(":focus")
    with step("Focus moved to an invalid field that is in view"):
        expect(focused).to_have_attribute("aria-invalid", "true")
        expect(focused).to_be_in_viewport()

    with step("It is the first invalid field on the page, and more than one field is invalid"):
        order = page.evaluate(
            """() => { const invalid = [...document.querySelectorAll('form [aria-invalid="true"]')];
                       return { count: invalid.length, focusedIndex: invalid.indexOf(document.activeElement) }; }"""
        )
        assert order["focusedIndex"] == 0, order
        assert order["count"] >= 2, order

    with step("The field is labelled, and its error message is shown and linked to it"):
        field_id = focused.get_attribute("id")
        expect(page.locator(f"label[for='{field_id}']")).to_have_count(1)
        error_id = focused.get_attribute("aria-describedby")
        assert error_id, "focused field has no aria-describedby"
        error = page.locator(f"#{error_id}")
        expect(error).to_be_visible()
        expect(error).not_to_have_text("")


def test_drawer_keyboard_focus_on_mobile(logged_in_page, step):
    """
    Regression #786: with the real keyboard, the drawer opens and closes with Enter and Space,
    focus moves into it on open and back to the menu button on close, and a closed drawer
    cannot be reached with Tab.
    """
    page = logged_in_page
    page.set_viewport_size(MOBILE_VIEWPORT)
    opener = page.get_by_role("button", name=OPEN_MENU)
    close = page.get_by_role("button", name=CLOSE_MENU)
    drawer = page.locator("#main-navigation")
    # The drawer's links fade in and out with a CSS transition (their `duration-300` also covers the
    # inherited `visibility`), so for a frame after the drawer opens they are not focusable yet, and
    # they stay focusable briefly after it closes. Wait for that state instead of racing it.
    first_link = drawer.get_by_role("link").first

    def focus_in_drawer():
        return page.evaluate("document.getElementById('main-navigation').contains(document.activeElement)")

    with step("Load a page with the drawer closed"):
        page.goto(f"{BASE_URL}/#/content-generation")
        page.wait_for_load_state("networkidle")
        expect(close).to_be_hidden()

    with step("Enter on the menu button opens the drawer and focuses its close button"):
        opener.focus()
        page.keyboard.press("Enter")
        expect(opener).to_have_attribute("aria-expanded", "true")
        expect(close).to_be_focused()
        expect(first_link).to_be_visible()

    with step("Tab moves into the drawer's links"):
        page.keyboard.press("Tab")
        assert focus_in_drawer(), "Tab from the close button did not reach the drawer's links"
        page.keyboard.press("Shift+Tab")
        expect(close).to_be_focused()

    with step("Enter on the close button closes the drawer and returns focus to the menu button"):
        page.keyboard.press("Enter")
        expect(close).to_be_hidden()
        expect(opener).to_be_focused()
        expect(opener).to_have_attribute("aria-expanded", "false")

    with step("Space opens it again, and Space on the close button closes it"):
        page.keyboard.press("Space")
        expect(close).to_be_focused()
        expect(first_link).to_be_visible()
        page.keyboard.press("Space")
        expect(close).to_be_hidden()
        expect(opener).to_be_focused()

    with step("Neither Tab nor Shift+Tab reaches the closed drawer"):
        expect(drawer).to_be_hidden()
        expect(first_link).to_be_hidden()
        page.keyboard.press("Shift+Tab")  # the drawer comes before the menu button in page order
        assert not focus_in_drawer(), "Shift+Tab reached a link in the closed drawer"
        opener.focus()
        for _ in range(3):
            page.keyboard.press("Tab")
            assert not focus_in_drawer(), "Tab reached a link in the closed drawer"
