from django.http import JsonResponse
from django.urls import path


def index(request):
    return JsonResponse({"message": "DevSet Django is running"})


urlpatterns = [path("", index)]
