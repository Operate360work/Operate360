from apps.access_management.services import engine_context


def member_for(request, action, lock=False):
    return engine_context(request, "data_model_designer", action, lock=lock)
