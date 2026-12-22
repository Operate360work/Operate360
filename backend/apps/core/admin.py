class NoHardDeleteMixin:
    def has_delete_permission(self, request, obj=None):
        return False
